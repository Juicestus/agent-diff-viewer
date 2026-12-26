package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

func main() {
	if len(os.Args) == 1 {
		runHook()
		return
	}
	if err := runCommand(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// Always exits normally, since a failing hook can block the agent
func runHook() {
	home, err := homeFolder()
	if err != nil {
		return
	}

	defer func() {
		if problem := recover(); problem != nil {
			logError(home, fmt.Errorf("crashed: %v", problem))
		}
	}()

	if err := recordHook(home); err != nil {
		logError(home, err)
	}
}

func recordHook(home string) error {
	var input HookInput
	if err := json.NewDecoder(os.Stdin).Decode(&input); err != nil {
		return fmt.Errorf("invalid hook input: %w", err)
	}

	config, err := readConfig(home)
	if err != nil {
		return err
	}

	// Checks both folders, since a session can move after it starts
	var problems []error
	recorded := map[Project]bool{}
	for _, folder := range []string{input.Folder, os.Getenv("CLAUDE_PROJECT_DIR")} {
		if folder == "" {
			continue
		}
		project, err := FindProject(folder)
		if errors.Is(err, ErrNoProject) || errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			problems = append(problems, err)
			continue
		}
		if config.isOn(project) && !recorded[project] {
			recorded[project] = true
			problems = append(problems, recordProject(home, project, input))
		}
	}
	return errors.Join(problems...)
}

func recordProject(home string, project Project, input HookInput) error {
	store, err := OpenStore(home, project)
	if err != nil {
		return err
	}
	recorder := Recorder{project, store}

	switch input.Event {
	case "PreToolUse":
		return recorder.BeforeEdit(input)
	case "Stop", "StopFailure", "Interrupt":
		return recorder.EndPrompt(input)
	default:
		return fmt.Errorf("unexpected event %q", input.Event)
	}
}

func homeFolder() (string, error) {
	if home := os.Getenv("AGENT_DIFF_HOME"); home != "" {
		return home, nil
	}
	home, err := os.UserHomeDir()
	return filepath.Join(home, ".agent-diff-viewer"), err
}

func logError(home string, problem error) {
	if err := os.MkdirAll(home, 0o700); err != nil {
		return
	}
	file, err := os.OpenFile(filepath.Join(home, "error.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer file.Close()
	fmt.Fprintln(file, time.Now().Format(time.RFC3339), problem)
}
