import * as vscode from "vscode";
import { ChangedFile, Changes } from "./recorder";

export interface Place {
    path: string;
    line?: number; // missing means the first change
}

export interface ShowOptions {
    place?: Place;
    keepCursor?: boolean;
}

export interface View {
    readonly tabs: vscode.Tab[];
    show(changes: Changes, options: ShowOptions): Promise<void>;
    missing(changes: Changes): ChangedFile[]; // files that only appear after showing again
}

export function openTabs(): vscode.Tab[] {
    return vscode.window.tabGroups.all.flatMap((group) => group.tabs);
}
