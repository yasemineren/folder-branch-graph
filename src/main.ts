import { Plugin, WorkspaceLeaf } from "obsidian";
import { FolderBranchGraphView, VIEW_TYPE_FOLDER_GRAPH } from "./graphView";

export default class FolderBranchGraphPlugin extends Plugin {
	async onload() {
		this.registerView(
			VIEW_TYPE_FOLDER_GRAPH,
			(leaf: WorkspaceLeaf) => new FolderBranchGraphView(leaf)
		);

		this.addRibbonIcon("git-fork", "Klasör Grafik Görünümü", () => {
			this.activateView();
		});

		this.addCommand({
			id: "open-folder-branch-graph",
			name: "Klasör Grafik Görünümünü Aç",
			callback: () => {
				this.activateView();
			},
		});
	}

	async activateView() {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_FOLDER_GRAPH)[0];

		if (!leaf) {
			leaf = workspace.getLeaf(true);
			await leaf.setViewState({
				type: VIEW_TYPE_FOLDER_GRAPH,
				active: true,
			});
		}

		workspace.revealLeaf(leaf);
	}
}
