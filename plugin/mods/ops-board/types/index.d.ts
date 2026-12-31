export type Box = ' ' | '~' | 'c' | '%' | 'b' | '^' | '!' | '?' | '>' | 'x' | '-'   // F207: ^ live testing; F216: c coded; F218: no [v] - a legacy [v] parses as [%]; F262: b bench testing
export type Priority = 'P1' | 'P2' | 'P3' | 'P4' | 'P5'
export type Ticket = {
  id: string; box: Box; title: string; line: string      // line = exact text after "- [b] "
  parent: string | null; indent: number; section: string // heading it sits under
  priority?: Priority
  rule?: number | 'critical' | 'depends-on' | 'default'    // A253/F217/F221: [priority-rule: N|critical|depends-on|default] beside the priority
  apps: string[]; decide: string | null; owner: string | null; tester: string | null; by: string[]
  benchTester?: string | null                            // F262: [bench-tester: @h] - who rules a [b] ticket
  liveTester?: string | null                             // F207: [live-tester: @h] - who rules a [^] ticket
  verified?: string | null                               // F218: [verified: PASS|FAIL|OWNER <date>] - the last verify pass
  session: string | null                                 // "(@cc-4ae496)" or F109 "(@cc-k7q2:asha:run)" tag, without parens
  workingSession?: string | null
  workingState?: 'active' | 'ended' | 'stale' | 'unknown'
  progress?: string | null                               // F238: [progress: ..] - the holder's last commit or stage, what is left
  assignedSession?: string | null                        // F178: [session: cc-1ir0] - the session the ticket is for
  done?: string                                          // F234: YYYY-MM-DD of the line's `**Done YYYY-MM-DD` stamp
  archived?: true                                        // F235: a row of TICKETS-archive.md, not of the board
}
// F235: archive - the closed rows of TICKETS-archive.md beside the board (missing: none)
export type Board = { path: string; mtimeMs: number; size: number; tickets: Ticket[]; error: string | null; archive?: Ticket[] }
export type IntakeDraft = {
  id: string; revision: string; type: 'B' | 'F'; title: string; description?: string
  steps?: string; severity?: string; reporter?: string; screenshot?: string; source?: string; sourceId?: string
  duplicates: string[]; ticketId?: string
}
export type IntakePaths = { file: string; mapping: string; folder: string }
export type IntakeView = { draft?: IntakeDraft; paths?: IntakePaths; edit?: { title: string; description: string }; busy?: boolean; picking?: boolean }
export type Member = { handle: string; emails: string[]; name?: string; lead?: true; roles?: string[] }   // name: the `  name:` line under it; lead: the `lead:` line names it; F207 roles: the `  role: a, b` line
export type Filter = { app: string | null; who: string | null; mine: boolean; showDone: boolean
                       only?: string | null }   // F215: an insight key (hooks/lib/board.ts insightMatch) - the Dashboard row the list is cut to
export type FilterPicker = { key: 'app' | 'who'; page: number } | null   // B35: the paged app / who list up
export type Lock = { path: string; ageMin: number; holder: string }
export type Machine = { at: number; drive: string; diskFree: number | null; diskTotal: number | null;
                        memFree: number | null; locks: Lock[]; hold: string | null; watchdogOff?: boolean    // bytes
                        board?: BoardFresh                                            // F82: only while behind
                        mute?: string }                                               // F87: watchdog.mute "<since> <note>", only while muted
// F82: pending's BOARD= - the main checkout behind its upstream; refused = board-fresh's last run refused a write.
export type BoardFresh = { state: 'stale' | 'refused'; behind: number; up: string; reason: string }
export type Window = { pct: number; resetsAt: string | null; source: 'host' | 'watch-cortana'; at: number }
export type Usage = { five: Window | null; seven: Window | null; spendLimitPct: number | null;
                      costUsd: number | null; decision: string | null    // decision = relay `chain decide` line
                      src?: string }                                     // B32: the CLI whose reading it is, as usage-watch names it
export type Level = 'green' | 'amber' | 'red'
export type Watch = { level: Level; reasons: string[] }
export type SeatUsage = { id: string; seat: string; elapsedMs: number | null; usd?: number; tokens?: number }
export type Stage = { n: number; code: string; ticket: string; title: string; after: string; files: string; state: string
                      model?: string | null   // F273: seat/model tokens after the ticket id on the `tickets:` line
                      landed?: string; seats?: SeatUsage[]; triage?: string; triageScope?: string; triageWhy?: string   // F99: the run file's landed cell (a sha), when it has one
                      noChainBlock?: boolean }   // B68: a `## Stages` row added mid-run (`relay-morpheus add`) with no `## Chain` block
export type RunLifecycle = 'active' | 'complete' | 'merged' | 'pushed' | 'unknown'
export type RunView = { id: string; title: string; done: number; total: number; owner: string | null; metered?: true;
                        stages: Stage[]; planned: boolean     // planned = chain planned, nothing dispatched
                        read?: 'ok' | 'failed'                // F273: its run file; none: not read (yet) - a finished run is read when opened
                        decisions: string[]                   // F50: parked `## Decisions` still unanswered, "Q1 F49 <question> - <what> waits on it"
                        // F85: from `relay-morpheus resume <id>` (the run file) and the .workflow.js beside it
                        mode: string | null                   // the Chain header's mode (agents / workflow); null: no chain
                        driver: string | null                 // the Chain header's driver cell `<tag> <YYYY-MM-DDTHH:MMZ>`; null: '-'
                        flights: Flight[]                     // the In-flight blocks
                        phases: PlanItem[][] | null           // the script's PLAN phases (read as data, never run); null: no script
                        branch?: string | null                // F281: `branch: <name>` header from the run file
                        lifecycle?: RunLifecycle              // F281: git-derived lifecycle for finished runs
                        landedIds?: string }                  // B75: the landed commits that lifecycle stands on
export type Flight = { n: number; by: string | null; run: string | null }   // its dispatcher's tag, its `run:` id
export type PlanItem = { n: number; ticket: string }
// F85: the engage confirm in the pane - what goes, and whether relay queue-run add goes first.
export type Engage = { id: string; text: string; queue: boolean }
export type StartRunDraft = { runner: 'gauntlet-run' | 'pending-sentinel'; mode: 'sequential' | 'parallel'; tickets: string[]; result?: string | null }
// F99: the Diagnose view in the pane - the verdict, one line per disagreement and, per closable
// stage, the relay-morpheus command that closes it by hand. F104: close = the closable stages
// with a derived sha (runs: the command Close runs, shown in its confirm); confirm = the stage asked.
export type Diagnose = { id: string; verdict: 'finished' | 'still running' | 'stalled' | 'inconsistent'; lines: string[]
                         byHand: string[]; close: { n: number; sha: string; why: string; runs: string }[]; confirm: number | null }
// F77: id = the form's Ticket field as typed ('' when opened with no ticket selected),
// resolved against the board case-insensitively (ticketById); ticket-meta gets the board's ID.
export type CloseChoice = 'close' | 'close-system-test' | 'close-not-possible' | 'fail' | 'bench' | 'to-live' | 'documented'
export type StatusDraft = { generation: number; id: string; target: 'pending' | 'blocked' | 'deferred' | CloseChoice | null; reason: string; expectedRow: string | null; result: string | null; busy: boolean; helpPath: string | null; mode: 'status' | 'help' | 'decide' }
// F178: kind 'session' picks one of `sessions` (the live ones, `@owner code`) into `session`, handle kept
export type AssignDraft = { id: string; kind: 'owner' | 'decide' | 'tester' | 'bench' | 'live' | 'session'; handle: string | null; result: string | null
  sessions?: LiveSession[]; session?: string | null }
export type PriorityDraft = {
  request: number; id: string; level: Priority | null; busy: boolean
  preview: { token: string; change: string } | null; result: string | null
}
export type AutoPriorityDraft = {
  request: number; selection: Record<string, string>; picker: { key: string; page: number } | null
  busy: boolean; error: string | null
  preview: { token: string | null; selectors: string[]; count: string; levels: string; changes: string[] } | null
}
// F203: the Priorities tab's rules (queue-jarvis `rules list`), the add/edit form and the apply preview.
// Rule and RulesPreview live here (the types contract must be self-contained); hooks/lib/rules.ts re-exports them.
export type Rule = { n: number; level: Priority; conditions: [string, string[]][] }
export type RulesPreview = { token: string | null; count: string; levels: string; changes: string[]; warning?: string }   // A253: warning - a hand-set priority goes down
export type RulesView = { loading: boolean; error: string | null; revision: string; rules: Rule[]; invalid: string[] }
export type RuleDraft = {
  request: number; n: number | null; level: Priority; values: Record<string, string[]>
  picker: { key: string; page: number } | null; busy: boolean; error: string | null; confirmDelete: boolean; revision: string
  origin: Rule | null   // the rule the form was opened on (null: a new rule)
}
export type RulesPreviewDraft = { request: number; busy: boolean; error: string | null; preview: RulesPreview | null }
export type LiveSession = { code: string; owner: string | null }
// F47 team management (T6): the Team view in the Tickets tab, and the Add person form
// (drawn as a form in the ops-board pane; `back` = where a finished add returns).
export type TeamView = { selected: string | null; confirm: boolean }
export type PersonDraft = { handle: string; name: string; emails: string; result: string | null; back: 'assign' | 'team' }
// F81: one line of `ticket-meta reconcile` (to === from: kept, evidence unclear) and the
// form in the pane: the proposals and the ids picked to apply.
export type Proposal = { id: string; from: Box; to: Box; why: string }
export type Reconcile = { rows: Proposal[]; picked: string[]; at?: number }   // at: opened late, then
// F306b: .skillator's orchestrate.json as read, repeated from hooks/lib/orch.ts: this contract has no import.
export type OrchParsed = {
  pool: { kind: 'tickets'; ids: string[] } | { kind: 'run'; id: string } | null
  lead: string | null; leadBy: string | null; fallback: { pin: string; to: string; reason: string } | null
  seen: Record<string, { cli: string; profile: string; h7: number | null; h5: number | null; at: string | null }>
  assigned: Record<string, string>
}
// F53: the Agents and Workflows tabs. Every field is one the engine reports (design F53, findings 1-5).
// The engine's AgentStatus (claude-code d.ts 566), repeated: this contract must be self-contained (no import).
export type AgentStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'
export type AgentKind = 'subagent' | 'teammate' | 'workflow'
export type AgentRow = {
  id: string                  // AgentInfo.id (d.ts 134) = AgentSpawnResult.agentId (435)
  kind: AgentKind             // agent.spawn workflow (360) / isTeammate (347); AgentInfo.teammateId (142) / type 'teammate' (154)
  name: string | null         // AgentInfo.name (183), else agent.spawn name (401)
  description: string         // AgentInfo.description (147) / agent.spawn description (284)
  type: string                // AgentInfo.type (154) / agent.spawn subagentType (293)
  model: string | null        // AgentSpawnResult.model (427); null when its spawn was not seen
  status: AgentStatus | null  // AgentInfo.status (163) while listed, else from its loop's events; null = dropped from the list, no end seen
  startedAt: number | null    // $.clock.now() as its agent.spawn settled; null when not seen
  lastAt: number | null       // its spawn, or the last turn.start (14068) / tool.call (203) / turn.complete (13974) carrying its id
  runId: string | null        // agent.spawn workflow.runId (367)
  listed: boolean             // in the last $.agent.list()
}
export type WorkflowRow = {
  key: string                 // runId, else 'call:' + the Workflow call's tool_use_id
  runId: string | null        // Workflow answer runId (22340) / agent.spawn workflow.runId (367)
  name: string | null         // Workflow answer workflowName (22338)
  remote: boolean             // Workflow answer taskType 'remote_agent' (22336) / status 'remote_launched' (22333)
  startedAt: number           // $.clock.now() when the run was first seen (its Workflow answer or first agent.spawn)
  error: string | null        // Workflow answer error (22351), or an errored call's text
  denied: number              // its agent() spawns that agent.spawn denied (454)
}
// F66: the Messages tab. Msg is one line of teams-uhura's inbox (<repo>/.git/skillator/
// team-inbox.jsonl); TeamsCfgView is what `team.mjs config show` says - never a secret.
export type Msg = { ts: string; from: string; to?: string; sent?: boolean; mention?: boolean; via?: 'card'; email: string; text: string; id: string }   // F245: mention = flagged at ingest; B64: via card = the sender is the name on a linked Workflows card
// F276/F277: the read-only Peers tab and Dashboard panel (hooks/lib/peers.ts) - validated, stripped
// peer-channel records; `first` is a message's first non-blank text line, `flags` its
// [names: ...] labels; a PeerLive's owner is what is drawn (the claim or '(unverified)').
export type PeerMsg = { id: string; ts: string; from: string; host: string; to: string; kind: string; ticket?: string; first: string; flags: string[] }
export type PeerLive = { code: string; sid: string; host: string; owner: string; branch: string; ticket: string | null; files: number; lastSeen: string; held?: boolean }   // F278: held = stale, kept under a watchdog hold
export type PeersView = { trust: string; live: PeerLive[]; msgs: PeerMsg[]; now: number; me: string | null; hold?: boolean }   // F277: me = this session's code (pane), null in the ops app; F278: hold = the watchdog hold is on
export type TeamsCfgView = { path: string; token: boolean; workflowUrl: string | null; port: number; statusPosts: boolean; tokenOptional: boolean }
// F240: what `team.mjs graph show` says (hooks/lib/graphsetup.ts parseGraphView) - never the
// client secret, only whether one is saved.
export type GraphView = {
  configured: boolean; missing: string | null; mode: 'delegated' | 'app'; tenant: string; clientId: string
  teamId: string | null; channelId: string | null; clientSecret: boolean; certPath: string | null; signedIn: boolean
  browserSignin?: boolean
  inbound: 'view' | 'poll' | 'webhook'; outbound: 'graph' | 'workflow'   // F245: absent = webhook / workflow
}
// F177: what `setup --status | --arm | --disarm | --ack` says (hooks/lib/teamsarm.ts parseArm).
// The URL is the tunnel's public callback URL: drawn on the Messages tab, never in a toast.
export type ArmView = {
  result: 'status' | 'armed' | 'refused' | 'failed' | 'disarmed' | 'acked'; why: string
  devtunnel: boolean; login: boolean; form: boolean; tunnel: boolean; hosted: boolean; listener: boolean
  port: number; url: string | null; urlChanged: boolean; expires: string | null
  note: string | null   // A235: e.g. a devtunnel the board cannot inspect - drawn dim, never a failure
}
// The setup form in the pane: only what is safe to hold in $.state - the field values
// live in the module (the token never reaches $.state); `rev` redraws it.
export type SetupView = { rev: number; field: string; result: string | null; confirmClear: boolean }
// F79: the Run tab - .skillator/run.json's entries (written only by live-friday's run-entries),
// the file as read (missing: no file yet, the first open scans), the confirm / rename form, one job.
export type RunEntry = {
  id: string; name: string; kind: string; target: string; args: string[]
  command: string; cwd: string; source: string; missing: boolean
}
export type RunFile = { path: string; entries: RunEntry[]; error: string | null; missing?: boolean }
export type RunForm = { mode: 'confirm' | 'rename'; id: string; name: string; result: string | null }
// B4: only the tail of the output is held (OUT_MAX).
export type Job = {
  id: string; name: string; argv: string[]; cwd: string
  started: number; ended: number | null; code: number | null
  stopped: boolean; error: string | null; out: string
}
// F75: the Explorer tab (hooks/lib/explorer.ts) - the tree's rows of open folders and
// the changes of open commits only; `open` holds the open sections, folders and commits.
export type Commit = { sha: string; short: string; date: string; author: string; authorEmail?: string; subject: string }
export type Change = { status: string; path: string; from: string | null; add: number | null; del: number | null }
export type TreeRow = { path: string; name: string; depth: number; dir: boolean; count: number }
export type StatusBadge = 'M' | 'A' | 'D' | 'R' | 'C' | '?' | 'U'
export type WorkTreeFile = { path: string; rawPath?: string; from?: string | null; rawFrom?: string | null; staged: StatusBadge | null; unstaged: StatusBadge | null; isUntracked: boolean; warning?: string; twin?: boolean }   // twin: a tracked record has this path too (deleted in the index, still on disk)
export type AiReviewResult = {
  status: 'ready' | 'unavailable' | 'fallback' | 'error'
  source: string
  findings: string[]
  draftMessage?: string
  summary?: string[]
  resolutions?: { path: string; summary: string }[]
  truncated?: boolean
  error?: string
}
export type ActionRunState = {
  status: 'idle' | 'running' | 'succeeded' | 'failed' | 'uncertain'
  code?: number | null
  stdout?: string
  stderr?: string
  startedAt?: number
  endedAt?: number
}
export type Explorer = {
  open: string[]; selected: string | null
  files: number | null                  // tracked files; null: not read yet
  tree: TreeRow[]; treeMore: number     // the rows drawn (open folders only); rows past MAX_TREE
  commits: Commit[] | null
  logNote?: string | null               // A304: why commits is null: the read failed, or git is slow; none: being read
  changes: Record<string, { list: Change[]; more: number }>   // open commits only
  error: string | null
  // F103: the branch's upstream (null: not read yet) and the commits it has that HEAD has not
  upstream: { name: string; ahead: number; behind: number } | 'none' | null
  incoming: Commit[] | null
  worktree: WorkTreeFile[] | null       // F133: working tree staged and unstaged files
  actionNotice?: string | null          // F154/F156: visible notice or error from a standalone git action
  refused?: { path: string; text: string; before: number }[]   // A195: stages git refused; before: the last press made by then
}
export type GitActivity = {
  root: string | null; branch: string | null; head: string | null
  lastFetchAt: number | null; fetchError: string | null; readError: string | null
  headNotice: 'new-local' | 'branch-changed' | 'head-changed' | null
  autoFetch: boolean
}
export type GitObservation = {
  root: string; branch: string | null; head: string | null
  descendsFromSeen: boolean | null; error: string | null
}
// F103 & F133: a git action planned - its argv (empty: a merge with no branch picked yet), warnings, the branches to pick from
export type ActionKind = 'fetch' | 'pull' | 'push' | 'revert' | 'merge' | 'commit' | 'sync' | 'switch'
// branch, head: what the plan stood on when the confirm opened - Run refuses if either moved
export type Action = {
  kind: ActionKind
  root?: string
  args: string[]
  warn: string[]
  pick: string[] | null
  result: string | null
  branch: string
  head: string
  message?: string
  commit?: string                       // F273: a revert's commit: its short sha and title
  files?: WorkTreeFile[]
  digest?: string[]
  auditWarning?: string
  conflictAi?: boolean
  stagedSig?: string
  aiReview?: AiReviewResult | null
  runState?: ActionRunState | null
  targetRef?: string | null
  untrackedBlockers?: string[]
}
export type LogEntry = { at: number; text: string }
export type HelpDoc = { id: string; content: string | null; error: string | null; path: string | null }
declare module 'claude-code' {
  interface PluginState {
    'ops-board': {
      actionFocus: string | null // F115: element key only, never input content
      gitActivity: GitActivity
      gitSeen: { root: string; branch: string; head: string } | null
      autoFetch: boolean
      commitView: 'local' | 'incoming'
      gitAutoPreview: boolean
      boardAt: number   // B73: moves with each write of board or archive (not of a workingState alone)
      board: Board | null; archive: Ticket[]; team: Member[]; me: string | null
      session: string | null   // F109: this session's sid (team.ts sessionTag), the band's
      sessionId: string | null   // F310: full host session id ($.session.id())
      yoda: 'ultra' | 'full' | 'lite' | 'off' | 'unknown' | null   // F219: code-yoda's level from .skillator/grayskull.md, the band's
      model: string | null          // F222: $.session.model(), the band's model segment after yoda
      effort: string | number | null   // F312: the main loop's last turn.step effort; null - not known (yet)
      settingWait: Record<'model' | 'effort', { to: string | null; draws: number }>   // F312: a Health dropdown's pick until the engine answers, and how often it had to be drawn anew
      tab: 'tickets' | 'runs' | 'health' | 'messages' | 'explorer' | 'run' | 'help' | 'log' | 'dashboard' | 'priorities' | 'docs' | 'peers' | 'orchestrator'; selected: string | null; expanded: string | null
      filter: Filter; filterOpen: boolean; filterPicker: FilterPicker
      ascii: boolean
      ticketOffset: number | null    // pinned Tickets list; null follows selection
      ticketsGroupMode: 'state' | 'priority' | 'both'   // F271: Tickets grouping (F201: state vs priority)
      recentClosed: number | null   // F234: the Dashboard's Recently closed window in days; null - not up
      recentSel: number             // B56: that list's selected row
      testerView: 'p12' | 'total' | '30d'   // F243: the Dashboard Testers grid's view; t cycles it
      openGroups: string[]   // status boxes and unfold:<personal section>; empty = collapsed
      openRunIds: string[]   // F273: Runs tab - ids of runs unfolded to their stages
      stageDetail: { id: string; n: number } | null   // F273: the one stage whose details are toggled open (run id, stage n)
      pickedRun: string | null   // F283: Workflows top-bar picker selected run id
      runsPickerOpen: boolean    // F283: Workflows fallback picker dropdown open
      runsPickerPage: number     // A278: the page of runs it shows
       runsOpen: ('runs' | 'workflows' | 'norun' | 'agents' | 'commits')[]   // F76/F273: Workflows tab sections; norun starts collapsed
      machine: Machine | null; usage: Usage | null; watch: Watch; notes: string[]
      profiles: { text: string | null; busy: boolean; at?: number } | null
      updateScope: 'profile' | 'all'
      runs: RunView[] | null; assign: AssignDraft | null; intake: IntakeView | null; priorityDraft: PriorityDraft | null; narrow: boolean
      autoPriority: AutoPriorityDraft | null
      priorityRules: RulesView | null; ruleDraft: RuleDraft | null; rulesPreview: RulesPreviewDraft | null   // F203
      engage: Engage | null             // F85: the engage confirm up in the Workflows tab
      startRun: StartRunDraft | null    // F113/A196: the Start Run form up in the Workflows tab
      openTickets: Ticket[]             // F113/A196: open tickets cached for Start Run form
      diagnose: Diagnose | null         // F99: the Diagnose view up in the Workflows tab
      relay: string | null   // F48 band: "RUN-0012 2/4", the first relay run not all done
      release: boolean       // F206: a release commit not yet on the upstream - the quick rows add push
      shift: { state: 'off' | 'armed' | 'expired'; by: string | null; at: string | null; expires: string | null } | null   // F279: shift-cortana's arm as read (the band's line)
      teamView: TeamView | null; person: PersonDraft | null
      statusFlight: number | null
      status: StatusDraft | null
      reconcile: Reconcile | null   // F81: the reconcile form up in the Tickets tab
      agents: AgentRow[]; workflows: WorkflowRow[]   // F53: the Agents and Workflows tabs
      // F66: the Messages tab - the inbox (newest MSG_MAX), the read marker's id, the
      // row picked / opened, the saved config's view, the setup form's safe part
      messages: Msg[]; msgRead: string | null; msgSelected: string | null; msgExpanded: string | null
      msgMentions: boolean   // F245 Q-3: f - only the messages flagged as mentions
      teamsCfg: TeamsCfgView | null; setup: SetupView | null; teamsArm: ArmView | null   // F177: what setup --status last said
      graphCfg: GraphView | null   // F240: what graph show last said
      peers: PeersView | null      // F276: the read-only Peers section; null = no peers/ dir
      peersHandover: string | null   // F279: the Peers tab's hand-over confirm - the live peer's code, or null
      orch: OrchParsed | null   // F306b: the parsed orchestrate.json; null = no pool / no file
      // F79: the Run tab - .skillator/run.json as read, the confirm / rename form, the one job (its output's tail)
      runFile: RunFile | null; runForm: RunForm | null; runJob: Job | null
      explorer: Explorer     // F75: what the Explorer tab draws, no more (B4)
      'explorer-action': Action | null   // F103: the git action confirm up in the Explorer tab
      log: LogEntry[]
      helpSel: string
      helpFilter: string
      helpArgs: string
      helpExpanded: boolean
      helpDoc: HelpDoc | null
    }
  }
}
