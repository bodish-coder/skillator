// Modified by the skillator project for browse-tars, 2026-12-27. See browse-tars/UPSTREAM.md.
//! Fork-only: adopt a URL the page routed to itself.
//!
//! A single page app answers a click by calling `history.pushState` and
//! rendering the next view in place. `bootstrap.js` tracks that in
//! `__virtualUrl` so `location.href` reads correctly, but nothing on the Rust
//! side ever looked at it, so the page had moved on while `page.url()` still
//! reported the old document. To a CDP client that is a click that did nothing,
//! and `tools/ab/clicklocal.mjs` reports it as `spa route: FAILED`.
//!
//! Ported from fork commit `d7dca7a`. Kept out of `page.rs` so an upstream
//! rewrite of that file does not touch it; Rust allows an inherent impl in any
//! module of the defining crate, so the call site still reads
//! `self.sync_virtual_url()`.

use url::Url;
use obscura_js::runtime::HistoryUpdate;

use crate::page::Page;

/// HTML "can have its URL rewritten": a document may only take a URL of its own origin.
/// Without an origin (`data:`, `about:`, `file:`) only the query of a file and the fragment can change.
fn may_rewrite_url(current: &Url, next: &Url) -> bool {
    if (current.username(), current.password()) != (next.username(), next.password()) {
        return false;
    }
    if current.origin().is_tuple() {
        return current.origin() == next.origin();
    }
    let without_free_parts = |url: &Url| {
        let mut url = url.clone();
        url.set_fragment(None);
        if url.scheme() == "file" {
            url.set_query(None);
        }
        url
    };
    without_free_parts(current) == without_free_parts(next)
}

impl Page {
    /// Adopt a URL the page routed to itself, without fetching anything.
    ///
    /// Returns whether the URL changed.
    pub fn sync_virtual_url(&mut self) -> bool {
        let Some(js) = self.js.as_mut() else {
            return false;
        };
        let Ok(value) = js.take_history_update() else {
            return false;
        };
        self.adopt_virtual_url(value)
    }

    /// Flush history mutations before replacing a document, without adopting
    /// a Location setter's uncommitted navigation preview.
    pub fn sync_history_updates(&mut self) -> bool {
        let Some(js) = self.js.as_mut() else { return false; };
        let Ok(value) = js.take_history_update() else { return false; };
        if !matches!(&value, HistoryUpdate::Entries { .. }) { return false; }
        self.adopt_virtual_url(value)
    }

    fn adopt_virtual_url(&mut self, value: HistoryUpdate) -> bool {
        let virtual_url = match &value {
            HistoryUpdate::Url(url) | HistoryUpdate::Entries { url, .. } => url,
        };
        if virtual_url.is_empty() {
            return false;
        };
        let Ok(parsed) = Url::parse(virtual_url) else {
            return false;
        };
        // page.url is the origin of the document for the host, and the page can write
        // `__virtualUrl`. So the rule of pushState must also hold here.
        let current = Url::parse(&self.url_string()).ok();
        let allowed = |url: &str| match (&current, Url::parse(url)) {
            (Some(current), Ok(next)) => may_rewrite_url(current, &next),
            _ => false,
        };
        let entries_allowed = match &value {
            HistoryUpdate::Url(_) => true,
            HistoryUpdate::Entries { urls, .. } => urls.iter().all(|url| allowed(url)),
        };
        if !entries_allowed || !allowed(virtual_url) {
            return false;
        }
        let changed = self.url.as_ref() != Some(&parsed);
        if matches!(&value, HistoryUpdate::Entries { .. }) {
            self.apply_history_update(value);
            self.url = Some(parsed);
            self.sync_js_session_history();
        } else if changed {
            self.url = Some(parsed);
            self.push_same_document_history(self.url_string());
        }
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_document_takes_only_urls_of_its_own_origin() {
        for (current, next, allowed) in [
            ("https://a.example/x", "https://a.example/y?q#f", true),
            ("https://a.example/x", "https://b.example/x", false),
            ("https://a.example/x", "http://a.example/x", false),
            ("https://a.example/x", "https://a.example:444/x", false),
            ("https://a.example/x", "https://user@a.example/x", false),
            ("https://a.example/x", "file:///C:/x", false),
            ("https://a.example/x", "about:blank", false),
            ("about:blank", "about:blank#f", true),
            ("about:blank", "https://a.example/", false),
            ("data:text/html,x", "data:text/html,x#f", true),
            ("data:text/html,x", "data:text/html,y", false),
            ("file:///C:/x", "file:///C:/x?q#f", true),
            ("file:///C:/x", "file:///C:/y", false),
        ] {
            assert_eq!(may_rewrite_url(&Url::parse(current).unwrap(), &Url::parse(next).unwrap()), allowed, "{current} -> {next}");
        }
    }
}
