# agent-diff-viewer

VS Code extension that shows everything Claude Code changed since the user last cleared, as one diff. A Go recorder in `recorder/` owns the snapshots, and the TypeScript in `src/` shows them. Claude Code and git projects only.

Keep this file short and current. `README.md` covers what users see.

## Rules

- `README.md` is written by the user. Don't edit it unless asked.
- Never write to a project's `.git`. Set `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY` and `GIT_ALTERNATE_OBJECT_DIRECTORIES` for every snapshot command.
- Comments are short labels, with no backticks or code in them. Don't start with the name of the thing, even in Go. Skip anything the code already makes clear. Say what the code does, starting with a verb, in plain neutral wording: "Prevents readers from seeing a partially written file", not "Readers never see a half-written file". Named constants are only for values that might change.
- Keep all Go tests in `recorder/recorder_test.go`, and only test behavior that matters.
- The user reads all the Go code. Work in small steps, and keep it idiomatic, well designed and easy to follow, even if it's longer.

## How it works

- Hooks go in the user's global Claude Code settings, never in a project. They run a copy of the recorder in `~/.agent-diff-viewer/bin`, which the extension updates when it starts.
- `~/.agent-diff-viewer/config.json` lists the projects to record. Each project's snapshots are in their own folder next to it.
- A snapshot is taken before the first possible write in a prompt, and another when it finishes, fails or is interrupted. A prompt with background agents ends when they finish.
- The diff compares the first snapshot since the last clear with the real files, so it's live, editable and includes the user's own edits.
- The last 20 prompts that changed files are remembered, even after a clear. Once a day, the recorder deletes snapshots that can't be shown anymore, prompts that never finished, and data for projects that haven't been recorded in 60 days.
- The recorder must never block the agent. Hook errors go to `~/.agent-diff-viewer/error.log`.

## Behavior to keep

- **Hidden** means the viewer stays closed but still records. **Off** means the project isn't recorded. Closing the tab or clearing isn't hiding, so the next prompt opens the viewer again.
- Opening must not interrupt the user. "New changes" shows instead if they used a file in the last 5 seconds, and the viewer opens once they stop. It also shows if the overview is next and Claude is in the active terminal, but then the viewer stays closed.
- Switching views keeps the file and place. Leaving file by file brings back the previous sidebar. The next and previous file shortcuts work in both views, or they would type characters into the code. Elsewhere they still type.

## VS Code limits

- The overview uses an internal command. It always hides unchanged lines and takes the cursor, so letters typed to Claude could land in the code. File by file doesn't take the cursor.
- Typing in the Claude Code panel can't be detected.
- Only shortcuts can tell which sidebar is open, which is why `package.json` repeats them for each built-in one.
- Only the first folder in a window is used.

## Development

- `npm run build`, `npm test`, and `npm run package` for one file per platform in `dist`. Packaging needs Node 22 (`nvm use`).
- `F5` opens `~/Projects/agent-test-edits` with the extension loaded. It shares the installed recorder and data, so it affects real projects too.
- To release: `npm version <version> --no-git-tag-version`, commit, push, then `npm run release`, which publishes on GitHub and the VS Code store. The script never commits. `npm run install-latest` installs the newest release.

## Later

- Mark one file as reviewed, with `Option+8`
- Tell the agent when the user edits its changes
- Other agents, and folders without git
