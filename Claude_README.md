# agent-diff-viewer

VS Code extension that shows everything a coding agent changed since you last reviewed, as one diff.

## Version one

Claude Code only, git projects only.

### Active and inactive

Switched from the status bar or command palette.

- **Active:** the diff opens by itself when a prompt that changed files finishes. If it's already open, it updates in place
- **Inactive:** nothing opens by itself, but changes are still recorded and the shortcuts still work

Hiding the diff lasts until the next prompt that changes files. It should open without taking the cursor from the current file (to test).

### Shortcuts

`'` is for looking, `8` is for marking as reviewed.

| Shortcut | Action |
|---|---|
| `Cmd+'` | Show or hide everything since the last clear |
| `Option+'` | Show or hide the last prompt only |
| `Cmd+Shift+'` | Jump to the list of changed files |
| `Cmd+8` | Clear, meaning everything is reviewed |
| `Cmd+Shift+8` | Undo the last clear |
| `Option+8` | Mark the current file as reviewed (later) |

### Diff

- One diff view across all changed files, plus a sidebar list to jump between them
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

The recorder is a Go program in `recorder/`. It owns all the snapshot logic, and the extension will call it. Claude Code runs it for each hook, so nothing stays running. If it fails, it writes to `~/.agent-diff-viewer/error.log` and never blocks the agent.

## Development

- `npm run build:recorder` builds `bin/recorder`, which the hooks run
- `npm run build` builds everything
- `npm test` runs the recorder tests
- `F5` in VS Code opens `agent-test-edits` with the extension loaded
- Live testing happens in `~/Projects/agent-test-edits`, the only place the hooks are registered for now

## Roadmap

- [x] Recorder
- [x] Show and hide the diff
- [ ] Active, inactive and opening automatically
- [ ] Clear, undo clear and last prompt only
- [ ] File list
- [ ] Setup command and packaging

## Source control

The extension never writes to the project or its `.git` folder. No commits, staging, branches, refs or stashes.

Snapshots use git's format but are stored in a separate folder outside the project, with their own index. Files in `.gitignore` are skipped.

## Later

- Delete old snapshots
- Mark one file as reviewed
- Tell the agent when you edit its changes
- Other agents
- Folders without git
