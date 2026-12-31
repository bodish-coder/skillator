# Services, prompts and recordings

Read the tool table in Stage 3, and the rest before the first paid job or prompt in Stage 4. The setup reads Connections.

## Tool for each shot

Choose the tool by what the shot has to do:

| The shot needs | Use |
|---|---|
| The user presenting, if the channel has an avatar | HeyGen, with the user's saved avatar and voice |
| Exact text, numbers, charts, diagrams, equations, code | Slides or animated HTML made here. AI video garbles text and invents detail |
| Illustration, background or thumbnail | Gemini images if the session has them, an image tool, or Higgsfield stills |
| Cinematic b-roll, or a recurring character or place | Higgsfield |
| One short extra clip | Gemini |
| Software or a real procedure | Screen recording by the user, or a filmed demo page |
| Narration without the avatar | The voice set in `channel.md`, the same throughout. With none set, a Higgsfield speech voice |

With an avatar, use it where a person adds trust: the opening, key turns and the close. Put graphics on screen while the voice continues in between. An unbroken talking head loses viewers and costs more.

## HeyGen

Check the balance with `get_current_user`. Use `create_video_from_avatar` for single shots, or `create_video_from_studio` for ordered scenes, and poll `get_video`. Use `create_speech` for voice only. Media inputs need a HeyGen asset or a public https link, so upload first. Avoid `create_video_agent` here: it writes its own version instead of following the approved storyboard.

## Higgsfield

Ask for the credit cost before each generation, because the connector has no spending cap and unlimited plans do not apply through it. Reuse one reference image for anything that recurs. Draft small, and pay for 1080p only on the shots you keep.

## Gemini

Gemini has two roles: the agent running this workflow, or a maker of images and short clips.

- If the session has a Google image or video tool, use it. API use is billed separately from the Gemini app, so include it in the bill.
- If not, as is usual in Claude, collect every Gemini shot into one list of paste-ready prompts, each with its length, frame shape and file name (`shot-04.mp4`). Send it once, straight after Decision 2, and continue with everything else meanwhile. If the files have not arrived by assembly, replace those shots with Higgsfield within the approved spend, or with graphics.
- Clips from the app are short, about 3-10 seconds on most paid plans, so split longer shots.
- A connector named "Gemini" in Claude's directory belongs to a crypto exchange and is not it.

## Prompt for any AI shot

One action per clip. Subject and action, setting, camera, light, style, length, frame shape, then "no on-screen text, no logos". Repeat the same style phrase in every shot, whichever service makes it, so they look like one film.

## Screen recordings

Give the user a click-by-click plan matched to the narration, straight after Decision 2. Ask for 1080p, notifications off, browser zoom around 125%, and two still seconds at the start and end. Look through the frames for passwords, keys, personal data, location or restricted material before a recording goes to any outside service.

## Failures

Read the error first. Change the prompt once and retry. If it fails again, switch to a graphic or a still that does the same job, note it, and continue.

## Downloads

If the workspace cannot download finished clips, do not look for a way around the block. Assemble inside HeyGen if every piece is there. Otherwise list the exact files for the user to save and attach.

## Connections

- HeyGen: `https://mcp.heygen.com/mcp/v1/`
- Higgsfield: `https://mcp.higgsfield.ai/mcp`

The user adds each one in Claude's connector settings, or as an MCP server in Codex or Gemini's command-line agent, and signs in on the service's own page. Both use the credits of the user's own plan. If neither is connected, still deliver the research, storyboard, graphics, prompts and assembly, and have the user generate the paid shots on the service's website.
