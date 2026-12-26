import * as vscode from "vscode";
import { Activity } from "./activity";
import { FileList } from "./fileList";
import { ChangedFile, Changes, Recorder } from "./recorder";
import { StatusBar } from "./statusBar";
import { OpenOptions, Viewer } from "./viewer";

type Scope = "sinceClear" | "lastPrompt";

const SCOPE_NAMES = { sinceClear: "Since last clear", lastPrompt: "Last prompt" };

// Decides which changes to show, and when
export class Reviewer {
    private scope: Scope = "sinceClear";
    private lastSeen?: string;

    constructor(
        private readonly recorder: Recorder,
        private readonly viewer: Viewer,
        private readonly list: FileList,
        private readonly status: StatusBar,
        private readonly activity: Activity,
        private readonly settings: vscode.Memento,
    ) {}

    async start(): Promise<Changes> {
        const changes = await this.load();
        this.lastSeen = changes.lastPrompt;
        return changes;
    }

    async stop(): Promise<void> {
        this.scope = "sinceClear";
        await this.viewer.hide();
        this.list.clear();
        this.status.hideWaiting();
    }

    async toggle(sidebar?: string): Promise<void> {
        if (this.viewer.isOpen) {
            await this.hide();
        } else {
            await this.show({ sidebar });
        }
    }

    async switchView(sidebar?: string): Promise<void> {
        if (!this.viewer.isOpen) return this.show({ sidebar });

        const changes = await this.load();
        if (changes.files.length === 0) return this.hide();
        await this.activity.whileOpening(() => this.viewer.switchView(changes, { sidebar }));
        await this.refresh();
    }

    async switchScope(): Promise<void> {
        const previous = this.scope;
        this.scope = this.viewer.isOpen && previous === "lastPrompt" ? "sinceClear" : "lastPrompt";

        const changes = await this.load();
        if (changes.files.length === 0) {
            this.status.say(`No changes: ${SCOPE_NAMES[this.scope].toLowerCase()}`);
            this.scope = previous;
            await this.load();
        } else {
            await this.show();
            this.status.say(`Showing changes: ${SCOPE_NAMES[this.scope].toLowerCase()}`);
        }
    }

    async show(options?: OpenOptions): Promise<void> {
        const changes = await this.load();
        if (changes.files.length === 0) return this.status.say("No agent changes to review");
        await this.activity.whileOpening(() => this.viewer.show(changes, options));
        await this.refresh();
    }

    async openFile(file: ChangedFile): Promise<void> {
        const changes = await this.load();
        await this.activity.whileOpening(() => this.viewer.showFile(changes, file));
        await this.refresh();
    }

    async clear(): Promise<void> {
        await this.recorder.clear();
        this.scope = "sinceClear";
        await this.hide();
        this.status.say("Marked everything as reviewed");
    }

    async undoClear(): Promise<void> {
        await this.recorder.undoClear();
        await this.show();
    }

    async toggleActive(): Promise<void> {
        await this.settings.update("active", !this.isActive);
        await this.refresh();
    }

    async refresh(): Promise<void> {
        const changes = await this.load();
        const isFinished = changes.lastPrompt !== this.lastSeen;
        this.lastSeen = changes.lastPrompt;

        const { isOpen, isOverview } = this.viewer;
        const missing = isOpen ? this.viewer.missing(changes).length : changes.files.length;
        const shouldShow = isFinished && this.isActive && missing > 0;
        const isInterrupting = this.activity.isEditing || (isOverview && this.activity.mayBeTypingToAgent);

        if (shouldShow && !isInterrupting) {
            await this.activity.whileOpening(() => this.viewer.show(changes, { keepCursor: true }));
            if (isOverview) this.activity.returnToAgent();
            this.status.hideWaiting();
        } else if (isOpen && isOverview && missing > 0) {
            this.status.showWaiting(`${missing} more ${missing === 1 ? "file" : "files"}`);
        } else if (shouldShow) {
            this.status.showWaiting("Changes ready");
        } else if (isOpen || changes.files.length === 0) {
            this.status.hideWaiting();
        }
    }

    private get isActive(): boolean {
        return this.settings.get("active", true);
    }

    private async hide(): Promise<void> {
        await this.viewer.hide();
        this.activity.returnToAgent();
        await this.refresh();
    }

    // Keeps the file list and status bar matching the changes in view
    private async load(): Promise<Changes> {
        const isLastPrompt = this.scope === "lastPrompt";
        const changes = await (isLastPrompt ? this.recorder.lastPromptChanges() : this.recorder.changes());
        this.list.update(changes, SCOPE_NAMES[this.scope]);
        this.status.update(this.isActive, changes.files.length);
        return changes;
    }
}
