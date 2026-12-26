# agent-diff-viewer

The plan and design are in `Claude_README.md`. Keep it current.

- `README.md` is written by the user at the end. Don't create or edit it.
- Never write to a project's `.git`. Set `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY` and `GIT_ALTERNATE_OBJECT_DIRECTORIES` for every snapshot command.
- Comments are short labels, with no backticks or code in them. Don't start with the name of the thing, even in Go. Skip anything the code already makes clear. Say what the code does, starting with a verb, in plain neutral wording: "Prevents readers from seeing a partially written file", not "Readers never see a half-written file". Named constants are only for values that might change.
- Keep all Go tests in `recorder/recorder_test.go`, and only test behavior that matters.
- The user reads all the Go code. Work in small steps, and keep it idiomatic, well designed and easy to follow, even if it's longer.
