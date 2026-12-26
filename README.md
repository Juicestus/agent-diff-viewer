# Agent Diff Viewer

Extension that makes it easy to follow along with your agents changes. 

Track your agent's edits

- since the last checkpoint (clear),
- since the last prompt,
- or over the last N prompts.

Completely seperate from your git history!

**NOTE:** currently only supports Claude Code, and projects that use git. 

## Setup 

Run one of the following from the command pallet,

| Command | Action |
| --- | --- |
| **Agent Diff: Set Up for All Projects** | Add the hooks and record every git project |
| **Agent Diff: Set Up for This Project** | Add the hooks if needed and record only the chosen projects |

## Show/Hide Extension

You can toggle with **`Ctrl+Shift+'`/`Cmd+Shift+'`**, or use this button:

<img width="200px" src="imgs/button.png"></img> 

## View Mode

Switch between views using **`Ctrl+'`/`Cmd+'`** (or **Agent Diff: Toggle Diff View Mode**).

| Overview | File By File | 
| --- | --- | 
| Shows all edits in a condensed diff view | Shows full diffs for each file (like source control) |
| <img width="400px" src="imgs/overview.png"></img> | <img width="400px" src="imgs/file-by-file.png"></img> |

## Clearing

When you understand all the changes that are being made, and want a clean slate of changes, you can **clear**. 

- Clear using **`Ctrl+8`/`Cmd+8`** (or **Agent Diff: Clear (Mark Reviewed)**).
- Undo a clear using **`Ctrl+Shift+8`/`Cmd+Shift+8`** (or **Agent Diff: Undo Clear**).

## Changes Since N Prompts Ago

The default mode is viewing all the changes since your last clear. 

You can also view the changes since `n` prompts ago. **NOTE:** actually right now, `n=1` only.

Toggle in and out of this mode with **`Alt+'`/`Opt+'`**.






