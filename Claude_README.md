# agent-diff-viewer

VS Code extension that shows everything a coding agent changed since you last reviewed, as one diff.

## Version one

Claude Code only, git projects only.

### Setup

Hooks go in the user's global Claude Code settings, never in a project. The recorder keeps its own list of projects to record in `~/.agent-diff-viewer/config.json`, and stops right away in any other project.

| Command | Action |
|---|---|
| Set Up for All Projects | Add the hooks and record every git project |
| Set Up for This Project | Add the hooks if needed and record only the chosen projects |
| Turn Off for This Project | Stop recording this project, even if all projects are on. Marks its current changes as reviewed and deletes its snapshots |
| Remove Setup | Take out the hooks and forget the chosen projects. Saved snapshots stay |

- If a project isn't being recorded, the status bar says so, and clicking it or using a shortcut offers to set it up
- The hooks run a copy of the recorder in `~/.agent-diff-viewer/bin`, since the extension's folder changes with each update. The extension keeps the copy up to date
- Only the first folder in a VS Code window is used

### Active and inactive

Switched from the status bar or command palette.

- **Active:** the viewer opens, in the view last used, by itself when a prompt that changed files finishes. If it's already open, it stays in the same view and place
- **Inactive:** nothing opens by itself, but changes are still recorded and the shortcuts still work

Hiding the viewer lasts until the next prompt that changes files.

It shows "Changes ready" in the status bar instead of opening when:

- You typed or clicked in a file in the last 5 seconds
- The overview is next, VS Code is in front and Claude Code is running in its active terminal. Opening the overview always takes the cursor, so letters typed to Claude could land in the code

File by file opens without taking the cursor. Typing in the Claude Code panel can't be detected, so letters could still land in the code there when the overview opens.

### Shortcuts

`'` is for looking, `8` is for marking as reviewed.

| Shortcut | Action |
|---|---|
| `Cmd+Shift+'` | Show or hide the viewer |
| `Cmd+'` | Switch between overview and file by file, or open the viewer |
| `Option+'` | Switch between the last prompt and everything since the last clear. Opens the last prompt if hidden |
| `Cmd+8` | Clear, meaning everything is reviewed |
| `Cmd+Shift+8` | Undo the last clear |
| `Option+8` | Mark the current file as reviewed (later) |

### Views

- **Overview:** every changed file in one scrolling diff. VS Code always hides unchanged lines here. New files wait in the status bar until the prompt finishes or you click
- **File by file:** one whole file at a time, picked from the sidebar list. New files appear in the list

Both views:

- Show edits live
- Keep the same file and place when switching
- Show the same changes as the sidebar list

Leaving file by file brings back the previous sidebar. VS Code only reveals which one was open to shortcuts, and only the built-in ones are covered. Otherwise it goes back to the last known one, starting with Explorer.

### Changes

- Changes keep adding up across prompts until cleared
- Hiding doesn't clear
- Your own edits after the first snapshot are included
- The right side of the diff is the real file, so it can be edited

## How it works

1. A Claude Code hook takes a snapshot before the agent's first possible write in a prompt
2. More hooks mark the end of the prompt: finished, failed or interrupted
3. The extension compares the first snapshot since the last clear with the current files
4. Clearing keeps only what's needed to undo it, and the next prompt that can write starts a new diff

A prompt with background agents ends when they finish.

The recorder is a Go program in `recorder/`. It owns all the snapshot logic, and the extension calls it. Claude Code runs it for each hook, so nothing stays running. If it fails, it writes to `~/.agent-diff-viewer/error.log` and never blocks the agent.

## Development

- `npm run build:recorder` builds `bin/recorder`, which setup copies for the hooks
- `npm run build` builds everything
- `npm test` runs the recorder tests
- `npm run package` builds one installable file per platform into `dist`
- `F5` in VS Code opens `agent-test-edits` with the extension loaded
- Live testing happens in `~/Projects/agent-test-edits`, after running Set Up for This Project there

### Releasing

1. Update the version with `npm version 0.2.0 --no-git-tag-version`
2. Commit and push
3. Run `npm run release`

The script checks that everything is committed and pushed, waits for the tests on Mac, Linux and Windows, and asks before tagging. GitHub then builds the packages and creates the release. Install one with `code --install-extension <file>`.

## Roadmap

- [x] Recorder
- [x] Show and hide the diff
- [x] Active, inactive and opening automatically
- [x] Clear, undo clear and last prompt only
- [x] File list
- [x] Overview and file by file
- [x] Setup commands
- [x] Delete old snapshots
- [x] Packaging
- [ ] First GitHub release
- [ ] Last N prompts and other later features
- [ ] Publish to the VS Code store

## Source control

The extension never writes to the project or its `.git` folder. No commits, staging, branches, refs or stashes.

Snapshots use git's format but are stored in a separate folder outside the project, with their own index. Files in `.gitignore` are skipped.

Once a day, when a prompt ends, the recorder deletes the project's snapshots that can't be shown anymore. It keeps the ones for the current diff, undo clear, the last prompt and running prompts, plus anything from the last hour.

## Later

- Delete leftover data for projects that no longer exist or aren't used anymore
- Command to show the last N prompts. It asks for a number, and `Option+'` goes back to everything since the last clear. The recorder needs to keep a short history of prompts
- Forget prompts that never finished because Claude Code was closed
- Mark one file as reviewed
- Tell the agent when you edit its changes
- Other agents
- Folders without git
