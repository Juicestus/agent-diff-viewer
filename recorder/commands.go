package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strconv"
)

var errUsage = errors.New("usage: recorder changes|clear|undo <folder>, recorder last <folder> <count>, or recorder show <folder> <snapshot> <file>")

type Changes struct {
	Root       string        `json:"root"`
	StoreDir   string        `json:"storeDir"`
	Since      TreeID        `json:"since"`
	Files      []ChangedFile `json:"files"`
	LastPrompt string        `json:"lastPrompt"` // differs each time a prompt finishes with changes
	Prompts    int           `json:"prompts"`    // how many finished prompts can be shown
}

type Commands struct {
	project   Project
	store     Store
	snapshots Snapshots
}

// Runs the commands the extension uses.
func runCommand(args []string) error {
	home, err := homeFolder()
	if err != nil {
		return err
	}
	if args[0] == "setup" {
		return runSetup(home, args[1:])
	}
	if len(args) < 2 {
		return errUsage
	}
	commands, err := openCommands(home, args[1])
	if err != nil {
		return err
	}

	switch name, rest := args[0], args[2:]; {
	case name == "changes" && len(rest) == 0:
		return commands.printChanges(func(state State) TreeID { return state.Baseline })
	case name == "last" && len(rest) == 1:
		count, err := strconv.Atoi(rest[0])
		if err != nil || count < 1 {
			return errUsage
		}
		return commands.printChanges(func(state State) TreeID { return state.beforeLast(count) })
	case name == "clear" && len(rest) == 0:
		return commands.clear()
	case name == "undo" && len(rest) == 0:
		return commands.undoClear()
	case name == "show" && len(rest) == 2:
		return commands.printFile(TreeID(rest[0]), rest[1])
	default:
		return errUsage
	}
}

func openCommands(home, folder string) (Commands, error) {
	project, err := FindProject(folder)
	if err != nil {
		return Commands{}, fmt.Errorf("%s: %w", folder, err)
	}
	store, err := OpenStore(home, project)
	if err != nil {
		return Commands{}, err
	}
	snapshots, err := OpenSnapshots(store, project)
	return Commands{project, store, snapshots}, err
}

// Compares a snapshot from the state with the current files.
func (c Commands) printChanges(since func(State) TreeID) error {
	state, err := c.store.Read()
	if err != nil {
		return err
	}
	changes := Changes{
		Root:     c.project.Root,
		StoreDir: c.store.dir,
		Since:    since(state),
		Files:    []ChangedFile{},
		Prompts:  len(state.Finished),
	}
	if last, exists := state.lastFinished(); exists {
		changes.LastPrompt = last.ID + string(last.After)
	}

	if changes.Since != "" {
		current, err := c.snapshots.Take()
		if err != nil {
			return err
		}
		changes.Files, err = c.snapshots.ChangedFiles(changes.Since, current)
		if err != nil {
			return err
		}
	}
	return json.NewEncoder(os.Stdout).Encode(changes)
}

func (c Commands) clear() error {
	return c.store.Update(func(state *State) error {
		current, err := c.snapshots.Take()
		if err != nil {
			return err
		}
		state.clear(current)
		return nil
	})
}

func (c Commands) undoClear() error {
	return c.store.Update(func(state *State) error {
		state.undoClear()
		return nil
	})
}

func (c Commands) printFile(snapshot TreeID, path string) error {
	content, err := c.snapshots.ReadFile(snapshot, path)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(content)
	return err
}
