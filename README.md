# Agent Diff Viewer

An extension that makes it easy to track your agent’s changes

- since the last checkpoint (clear),
- since the last prompt,
- or over the last N prompts.

Completely separate from your git history! **NOTE:** currently only supports Claude Code, and projects using git. 

## Setup 

Run one of the following from the command palette,

| Command | Action |
| --- | --- |
| **Agent Diff: Set Up for All Projects** | Add the hooks and record every git project |
| **Agent Diff: Set Up for This Project** | Add the hooks if needed and record only the chosen projects |

The viewer opens by itself when Claude finishes a prompt that changed files.

## View Mode

Switch between views using **`Ctrl+'`/`Cmd+'`**, or **Agent Diff: Toggle Diff View Mode**.

| File By File | Overview |
| --- | --- | 
| Shows full diffs for each file (like source control). | Shows all edits in a condensed diff view |
| <img width="400px" src="imgs/file-by-file.png"></img> | <img width="400px" src="imgs/overview.png"></img> |

You can go to the next and prev. file using **`Alt+]`/`Opt+]`** and **`Alt+[`/`Opt+[`**. 

## Clearing

When you understand all the changes that are being made, and want a clean slate of changes, you can **clear**. 

- Clear using **`Ctrl+8`/`Cmd+8`**, or **Agent Diff: Clear (Mark Reviewed)**.
- Undo a clear using **`Ctrl+Shift+8`/`Cmd+Shift+8`**, or **Agent Diff: Undo Clear**.

## Changes Since N Prompts Ago

View the changes since the last prompt using **`Alt+'`/`Opt+'`**. Press it again to go back to all the changes since your last clear.

You can also view changes over the last N prompts using **Agent Diff: See Last N Prompts**.

## Show/Hide Extension

You can toggle with **`Ctrl+Shift+'`/`Cmd+Shift+'`**, or use this button:

<img width="200px" src="imgs/button.png"></img>

---

I took some inspiration from [Turn Diff](https://github.com/ZhenyaUsenko/vscode-claude-turn-diff) and [Redline](https://marketplace.visualstudio.com/items?itemName=grabowskmr.redline-for-claude-code).
