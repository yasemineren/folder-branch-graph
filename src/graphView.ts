import { ItemView, WorkspaceLeaf, TFolder, TFile, getAllTags } from "obsidian";
import cytoscape, { Core, ElementDefinition } from "cytoscape";

export const VIEW_TYPE_FOLDER_GRAPH = "folder-branch-graph-view";
type BranchMode = "files" | "tags";

export class FolderBranchGraphView extends ItemView {
	private cy: Core | null = null;
	private expandedFolders: Set<string> = new Set();
	private branchMode: BranchMode = "files";

	constructor(leaf: WorkspaceLeaf) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_FOLDER_GRAPH;
	}

	getDisplayText(): string {
		return "Klasör Grafik Görünümü";
	}

	getIcon(): string {
		return "git-fork";
	}

	async onOpen() {
		const container = this.containerEl.children[1] as HTMLElement;
		container.empty();
		container.addClass("folder-graph-container");

		// Üst kontrol çubuğu
		const toolbar = container.createDiv({ cls: "folder-graph-toolbar" });

		const modeBtn = toolbar.createEl("button", { text: "Mod: Sayfalar" });
		modeBtn.onclick = () => {
			this.branchMode = this.branchMode === "files" ? "tags" : "files";
			modeBtn.setText(
				this.branchMode === "files" ? "Mod: Sayfalar" : "Mod: Etiketler"
			);
			this.renderGraph();
		};

		const collapseBtn = toolbar.createEl("button", { text: "Tümünü Daralt" });
		collapseBtn.onclick = () => {
			this.expandedFolders.clear();
			this.renderGraph();
		};

		const refreshBtn = toolbar.createEl("button", { text: "Yenile" });
		refreshBtn.onclick = () => this.renderGraph();

		// Grafik tuvali
		const graphEl = container.createDiv({ cls: "folder-graph-canvas" });

		// Obsidian'ın aktif tema yazı rengini al (Karanlık modda siyah yazı sorununu önler)
		const textColor =
			getComputedStyle(document.body).getPropertyValue("--text-normal").trim() ||
			"#dcddde";

		this.cy = cytoscape({
			container: graphEl,
			style: [
				{
					selector: "node",
					style: {
						label: "data(label)",
						color: textColor,
						"font-size": "12px",
						"text-valign": "bottom",
						"text-margin-y": 6,
					},
				},
				{
					selector: 'node[type="folder"]',
					style: {
						"background-color": "#7c3aed",
						shape: "round-rectangle",
						width: 36,
						height: 28,
					},
				},
				{
					selector: 'node[type="tag"]',
					style: {
						"background-color": "#059669",
						shape: "diamond",
						width: 26,
						height: 26,
					},
				},
				{
					selector: 'node[type="file"]',
					style: {
						"background-color": "#3b82f6",
						width: 20,
						height: 20,
					},
				},
				{
					selector: "edge",
					style: {
						width: 1.5,
						"line-color": "#64748b",
						"curve-style": "bezier",
						"target-arrow-shape": "triangle",
						"target-arrow-color": "#64748b",
					},
				},
			],
		});

		this.cy.on("tap", "node", (evt) => {
			const node = evt.target;
			const type = node.data("type");
			const path = node.data("path");

			if (type === "folder") {
				if (this.expandedFolders.has(path)) {
					this.expandedFolders.delete(path);
				} else {
					this.expandedFolders.add(path);
				}
				this.renderGraph();
			} else if (type === "file") {
				const file = this.app.vault.getAbstractFileByPath(path);
				if (file instanceof TFile) {
					this.app.workspace.getLeaf(false).openFile(file);
				}
			}
		});

		this.renderGraph();
	}

	private buildElements(): ElementDefinition[] {
		const elements: ElementDefinition[] = [];
		const addedIds = new Set<string>();

		const addNode = (id: string, label: string, type: string, path: string) => {
			if (addedIds.has(id)) return;
			addedIds.add(id);
			elements.push({ data: { id, label, type, path } });
		};

		const addEdge = (source: string, target: string) => {
			const id = `edge:${source}->${target}`;
			if (addedIds.has(id)) return;
			addedIds.add(id);
			elements.push({ data: { id, source, target } });
		};

		const folders = this.app.vault
			.getAllLoadedFiles()
			.filter((f): f is TFolder => f instanceof TFolder && f.path !== "/");

		for (const folder of folders) {
			const folderId = `folder:${folder.path}`;
			addNode(folderId, folder.name, "folder", folder.path);

			if (folder.parent && folder.parent.path !== "/") {
				addEdge(`folder:${folder.parent.path}`, folderId);
			}

			if (this.expandedFolders.has(folder.path)) {
				const mdFiles = folder.children.filter(
					(c): c is TFile => c instanceof TFile && c.extension === "md"
				);

				for (const file of mdFiles) {
					const fileId = `file:${file.path}`;
					addNode(fileId, file.basename, "file", file.path);

					if (this.branchMode === "files") {
						addEdge(folderId, fileId);
					} else {
						const cache = this.app.metadataCache.getFileCache(file);
						const tags = cache ? getAllTags(cache) || [] : [];

						if (tags.length === 0) {
							addEdge(folderId, fileId);
						} else {
							for (const tag of tags) {
								const tagId = `tag:${folder.path}:${tag}`;
								addNode(tagId, tag, "tag", tag);
								addEdge(folderId, tagId);
								addEdge(tagId, fileId);
							}
						}
					}
				}
			}
		}

		return elements;
	}

	private renderGraph() {
		if (!this.cy) return;
		this.cy.elements().remove();
		this.cy.add(this.buildElements());
		this.cy
			.layout({
				name: "cose",
				animate: true,
				animationDuration: 300,
				nodeRepulsion: () => 8000,
			})
			.run();
	}

	async onClose() {
		this.cy?.destroy();
		this.cy = null;
	}
}
