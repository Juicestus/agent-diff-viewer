import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { ClaudeSettings, HOOK_EVENTS } from "./claudeSettings";
import { Recorder, SetupStatus } from "./recorder";

export type SetupState = "noProject" | "notSetUp" | "off" | "on";

// Chooses which projects to record, and installs the hooks that record them
export class Setup {
    private readonly settings = new ClaudeSettings();

    constructor(private readonly recorder: Recorder) {}

    async state(): Promise<SetupState> {
        const status = await this.recorder.setupStatus();
        if (!status.root) return "noProject";
        if (!(await this.settings.hasHooks(this.installedPath(status)))) return "notSetUp";
        return status.on ? "on" : "off";
    }

    // Asks which projects to record
    async offer(): Promise<void> {
        const thisProject = { label: "This project", description: "Record only the projects you choose" };
        const allProjects = { label: "All projects", description: "Record every git project" };
        const choice = await vscode.window.showQuickPick([thisProject, allProjects], { title: "Set Up Agent Diff" });
        if (choice === thisProject) await this.useThisProject();
        if (choice === allProjects) await this.useAllProjects();
    }

    async useAllProjects(): Promise<void> {
        const status = await this.recorder.setupStatus();
        if (!(await this.installHooks(status, "all projects"))) return;
        await this.recorder.setup("on-all");

        // Includes this project even if it was turned off before
        if (status.root) await this.recorder.setupProject("on");
        this.confirm("Recording all git projects");
    }

    async useThisProject(): Promise<void> {
        const status = await this.recorder.setupStatus();
        if (!status.root) throw new Error("Agent Diff needs a git project");

        const hasHooks = await this.settings.hasHooks(this.installedPath(status));
        const isSwitching = hasHooks && status.all && status.on;
        if (isSwitching) {
            const detail = "All projects are being recorded now. This stops recording any you haven't chosen.";
            if (!(await this.ask("Record only the projects you choose?", detail, "Switch"))) return;
        }
        if (!(await this.installHooks(status, "this project"))) return;

        await this.recorder.setupProject(hasHooks && !isSwitching ? "on" : "only");
        this.confirm("Recording this project");
    }

    async turnOff(): Promise<void> {
        const detail = "Current changes will be marked as reviewed, and this project's snapshots deleted. Other projects stay as they are.";
        if (!(await this.ask("Stop recording this project?", detail, "Turn Off"))) return;
        await this.recorder.setupProject("off");
    }

    async remove(): Promise<void> {
        const status = await this.recorder.setupStatus();
        const detail = `Removes our hooks from ${this.settings.path} and stops recording every project. Saved snapshots stay in ${status.home}.`;
        if (!(await this.ask("Remove Agent Diff setup?", detail, "Remove"))) return;
        await this.settings.removeHooks(this.installedPath(status));
        await this.recorder.setup("reset");
    }

    // Copies the recorder out of the extension, whose folder changes with each update
    async updateRecorder(): Promise<void> {
        const installed = this.installedPath(await this.recorder.setupStatus());
        const [current, previous] = await Promise.all([
            fs.readFile(this.recorder.program),
            fs.readFile(installed).catch(() => undefined),
        ]);
        if (previous?.equals(current)) return;

        const temp = `${installed}.${process.pid}.tmp`;
        await fs.mkdir(path.dirname(installed), { recursive: true, mode: 0o700 });
        await fs.writeFile(temp, current, { mode: 0o755 });
        await fs.rename(temp, installed);
    }

    private async installHooks(status: SetupStatus, projects: string): Promise<boolean> {
        const program = this.installedPath(status);
        if (!(await this.settings.hasHooks(program))) {
            const detail = [
                `Adds hooks (${HOOK_EVENTS.join(", ")}) to ${this.settings.path}. Your other settings stay as they are.`,
                `Snapshots of your files are saved in ${status.home}. Files in .gitignore are skipped.`,
            ].join("\n\n");
            if (!(await this.ask(`Set up Agent Diff for ${projects}?`, detail, "Set Up"))) return false;
        }
        await this.updateRecorder();
        await this.settings.addHooks(program);
        return true;
    }

    private installedPath({ home }: SetupStatus): string {
        return path.join(home, "bin", path.basename(this.recorder.program));
    }

    private async ask(question: string, detail: string, action: string): Promise<boolean> {
        const options = { modal: true, detail };
        return (await vscode.window.showInformationMessage(question, options, action)) === action;
    }

    private confirm(message: string): void {
        vscode.window.showInformationMessage(message);
    }
}
