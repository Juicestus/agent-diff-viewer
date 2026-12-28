import * as path from "node:path";
import * as vscode from "vscode";
import { FileList } from "./fileList";
import { FileView } from "./fileView";
import { Overview } from "./overview";
import { ChangedFile, Changes } from "./recorder";
import { Place, View } from "./view";

type ViewName = "overview" | "file";

export interface OpenOptions {
    sidebar?: string; // command that brings back the sidebar the user had open
    keepCursor?: boolean;
}

// Switches between the two views and remembers the reader's place
export class Viewer {
    private readonly views: Record<ViewName, View> = { overview: new Overview(), file: new FileView() };
    private changes?: Changes;
    private place?: Place;
    private isOpening = false;

    constructor(
        private readonly list: FileList,
        private readonly settings: vscode.Memento,
    ) {}

    register(): vscode.Disposable {
        this.updateShortcuts();
        return vscode.Disposable.from(
            vscode.window.tabGroups.onDidChangeTabs(() => this.updateShortcuts()),
            vscode.window.tabGroups.onDidChangeTabGroups(() => this.updateShortcuts()),
            vscode.window.onDidChangeTextEditorVisibleRanges(({ textEditor, visibleRanges }) => {
                if (visibleRanges.length > 0) this.remember(textEditor, visibleRanges[0].start.line);
            }),
            vscode.window.onDidChangeTextEditorSelection(({ textEditor, kind }) => {
                const line = textEditor.visibleRanges[0]?.start.line;
                if (kind !== undefined && line !== undefined) this.remember(textEditor, line);
            }),
        );
    }

    get isOpen(): boolean {
        return this.view.tabs.length > 0;
    }

    get isOverview(): boolean {
        return this.viewName === "overview";
    }

    missing(changes: Changes): ChangedFile[] {
        return this.view.missing(changes);
    }

    async show(changes: Changes, options: OpenOptions = {}): Promise<void> {
        const oldTabs = this.allTabs;
        const place = this.place;

        this.isOpening = true;
        try {
            if (this.isOverview) await this.list.leave();
            await this.view.show(changes, { place, keepCursor: options.keepCursor });
            await this.close(oldTabs.filter((tab) => !this.isShowing(tab)));
        } finally {
            this.isOpening = false;
        }

        this.changes = changes;
        const current = changes.files.find((file) => file.path === place?.path) ?? changes.files[0];
        this.place = place?.path === current.path ? place : { path: current.path };
        if (!this.isOverview) await this.list.select(current.path, options.sidebar);
    }

    // Goes around to the other end of the list
    async showNeighbor(changes: Changes, step: 1 | -1): Promise<void> {
        const { files } = changes;
        const current = files.findIndex((file) => file.path === this.place?.path);
        const next = current < 0 ? 0 : (current + step + files.length) % files.length;
        this.place = { path: files[next].path };
        await this.show(changes);
    }

    async showFile(changes: Changes, file: ChangedFile): Promise<void> {
        await this.settings.update("view", "file");
        this.place = { path: file.path };
        await this.show(changes, { keepCursor: true });
    }

    async switchView(changes: Changes, options: OpenOptions): Promise<void> {
        await this.settings.update("view", this.isOverview ? "file" : "overview");
        await this.show(changes, options);
    }

    async hide(): Promise<void> {
        await this.list.leave();
        await this.close(this.allTabs);
    }

    private get viewName(): ViewName {
        return this.settings.get("view", "file");
    }

    private get view(): View {
        return this.views[this.viewName];
    }

    private get allTabs(): vscode.Tab[] {
        return [...this.views.overview.tabs, ...this.views.file.tabs];
    }

    // Prevents the file shortcuts from working anywhere else
    private updateShortcuts(): void {
        const isActive = this.allTabs.some((tab) => tab.isActive && tab.group.isActive);
        void vscode.commands.executeCommand("setContext", "agentDiff.isViewerActive", isActive);
    }

    private isShowing(tab: vscode.Tab): boolean {
        return tab.isActive && this.view.tabs.includes(tab);
    }

    private async close(tabs: vscode.Tab[]): Promise<void> {
        // Skips tabs that VS Code already replaced
        const open = this.allTabs.filter((tab) => tabs.includes(tab));
        await vscode.window.tabGroups.close(open, true);
    }

    private remember({ document }: vscode.TextEditor, line: number): void {
        if (this.isOpening || !this.changes || document.uri.scheme !== "file") return;
        if (!this.view.tabs.some((tab) => tab.isActive)) return;

        const file = path.relative(this.changes.root, document.uri.fsPath).split(path.sep).join("/");
        if (this.changes.files.some((changed) => changed.path === file)) this.place = { path: file, line };
    }
}
