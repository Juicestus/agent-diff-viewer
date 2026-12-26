import * as vscode from "vscode";
import { Activity } from "./activity";
import { DiffView, showFile } from "./diffView";
import { FileList } from "./fileList";
import { ChangedFile, Changes, Recorder } from "./recorder";
import { StatusBar } from "./statusBar";

const REFRESH_DELAY_MS = 300;

// Decides what to show, and when
export class Reviewer {
    private readonly allChanges = new DiffView("Agent Changes");
    private readonly lastPrompt = new DiffView("Last Prompt");
    private lastSeen?: string;
    private timer?: NodeJS.Timeout;

    constructor(
        private readonly recorder: Recorder,
        private readonly files: FileList,
        private readonly status: StatusBar,
        private readonly activity: Activity,
        private readonly settings: vscode.Memento,
    ) {}

    register(): vscode.Disposable {
        return vscode.Disposable.from(this.allChanges.trackScrolling(), this.lastPrompt.trackScrolling());
    }

    get isActive(): boolean {
        return this.settings.get("active", true);
    }

    async start(): Promise<Changes> {
        const changes = await this.recorder.changes();
        this.lastSeen = changes.lastPrompt;
        this.files.update(changes);
        this.status.update(this.isActive, changes.files.length);
        return changes;
    }

    // Waits for a pause, since agents often change several files at once
    refreshSoon(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.refresh(), REFRESH_DELAY_MS);
    }

    async toggle(): Promise<void> {
        if (this.allChanges.isOpen) {
            await this.allChanges.hide();
            await this.refresh();
        } else {
            await this.showAll();
        }
    }

    async toggleLastPrompt(): Promise<void> {
        if (this.lastPrompt.isOpen) return this.lastPrompt.hide();

        const changes = await this.recorder.lastPromptChanges();
        if (changes.files.length === 0) return this.status.say("No changes from the last prompt");
        await this.activity.whileOpening(() => this.lastPrompt.show(changes));
    }

    async openFile(file: ChangedFile): Promise<void> {
        const changes = await this.recorder.changes();
        await this.activity.whileOpening(() => showFile(changes, file));
    }

    async clear(): Promise<void> {
        await this.recorder.clear();
        await this.allChanges.hide();
        await this.lastPrompt.hide();
        await this.refresh();
        this.status.say("Marked everything as reviewed");
    }

    async undoClear(): Promise<void> {
        await this.recorder.undoClear();
        await this.showAll();
    }

    async toggleActive(): Promise<void> {
        await this.settings.update("active", !this.isActive);
        await this.refresh();
    }

    async showAll(): Promise<void> {
        const changes = await this.recorder.changes();
        if (changes.files.length === 0) {
            this.status.say("No agent changes to review");
        } else {
            await this.activity.whileOpening(() => this.allChanges.show(changes));
        }
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        const changes = await this.recorder.changes();
        const finished = changes.lastPrompt !== this.lastSeen;
        this.lastSeen = changes.lastPrompt;

        this.files.update(changes);
        this.status.update(this.isActive, changes.files.length);

        const isOpen = this.allChanges.isOpen;
        const waiting = isOpen ? this.allChanges.missing(changes).length : 0;
        const wantsDiff = finished && this.isActive && changes.files.length > 0 && (!isOpen || waiting > 0);

        if (wantsDiff && !this.activity.isBusy) {
            await this.activity.whileOpening(() => this.allChanges.show(changes));
            this.activity.returnToAgent();
            this.status.hideWaiting();
        } else if (waiting > 0) {
            this.status.showWaiting(`${waiting} more ${waiting === 1 ? "file" : "files"}`);
        } else if (wantsDiff) {
            this.status.showWaiting("Changes ready");
        } else if (isOpen || changes.files.length === 0) {
            this.status.hideWaiting();
        }
    }
}
