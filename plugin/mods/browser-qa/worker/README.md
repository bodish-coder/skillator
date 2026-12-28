# Isolated local browser fixture worker

This worker runs one Skillator QA job per Linux container. It serves the job's HTML at a new loopback origin and starts one sandboxed Chromium session. Compose jobs from fixtures you own. The worker accepts local fixture paths, clicks, fills, text reads, and an explicit screenshot request over standard input. It exits after the job. The container receives no mounts, network access, host credentials, or published ports. Screenshots are returned in memory when requested.

Build from the repository root with Linux Docker containers. Use a Docker host that permits Chromium's unprivileged user-namespace sandbox. On hosts that need an adjusted seccomp profile, use the [Playwright Docker profile](https://playwright.dev/docs/docker#crawling-and-scraping) by adding `--security-opt seccomp=/path/to/seccomp_profile.json` before the image. Keep the non-root user and the required isolation flags.

```sh
docker build -f plugin/mods/browser-qa/worker/Dockerfile \
  -t skillator-browser-qa:local plugin/mods/browser-qa

printf '%s\n' '{"pages":{"/":"<h1>Local fixture</h1>"},"actions":[{"type":"goto","path":"/"},{"type":"text","selector":"h1"}]}' |
  docker run --rm -i --init --network none --read-only \
    --cap-drop ALL --security-opt no-new-privileges --user node \
    --tmpfs /tmp:rw,nosuid,nodev,mode=1777,size=512m --shm-size 128m \
    --memory 1g --cpus 2 --pids-limit 256 skillator-browser-qa:local
```

Expected response is `{"results":[{"text":"Local fixture"}]}`. Job HTML can refer to other pages in its `pages` object with paths such as `/frame`. The runtime fetches only this fixture origin, Chromium opens no connection of its own, and the container disables external networking. Before it loads the browser, the worker removes every variable from its environment that is not on the allowlist in `runtime/sandbox.mjs`. Linux still shows the start values in `/proc/<pid>/environ`, so do not pass secrets to the container. The worker refuses to start on a networked container or as root, and passes Chromium only the allowlisted fixture environment. `node --test plugin/mods/browser-qa/worker/job.test.mjs` verifies the input contract, the environment allowlist, and cleanup without Docker.
