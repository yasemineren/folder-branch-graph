import { ItemView, WorkspaceLeaf, TFolder, TFile, getAllTags } from "obsidian";
import * as d3 from "d3";

export const VIEW_TYPE_FOLDER_GRAPH = "folder-branch-graph-view";

interface GraphNode extends d3.SimulationNodeDatum {
	id: string;
	label: string;
	type: "folder" | "file" | "tag";
	path: string;
	radius: number;
}

interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
	id: string;
	source: string | GraphNode;
	target: string | GraphNode;
	kind: "hierarchy" | "tag" | "wikilink";
}

export class FolderBranchGraphView extends ItemView {
	private simulation: d3.Simulation<GraphNode, GraphLink> | null = null;
	private svg: d3.Selection<SVGSVGElement, unknown, null, undefined> | null = null;
	private rootGroup: d3.Selection<SVGGElement, unknown, null, undefined> | null = null;
	private graphEl: HTMLElement | null = null;

	private expandedFolders: Set<string> = new Set();
	private nodePositions: Map<string, { x: number; y: number }> = new Map();

	private showFiles = true;
	private showTags = false;
	private showWikilinks = true;
	private currentZoom = 1;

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
		container.addClass("fbg-container");

		this.graphEl = container.createDiv({ cls: "fbg-canvas" });

		// Sağ üstte Obsidian tarzı yüzen filtre paneli
		const panel = container.createDiv({ cls: "fbg-controls" });
		panel.createDiv({ cls: "fbg-controls-title", text: "Görünüm" });

		this.createToggle(panel, "Sayfalar (tıklayınca)", this.showFiles, (val) => {
			this.showFiles = val;
			this.updateGraph();
		});

		this.createToggle(panel, "Etiketler (#tag)", this.showTags, (val) => {
			this.showTags = val;
			this.updateGraph();
		});

		this.createToggle(panel, "Not bağlantıları", this.showWikilinks, (val) => {
			this.showWikilinks = val;
			this.updateGraph();
		});

		const btnRow = panel.createDiv({ cls: "fbg-btn-row" });

		const expandAllBtn = btnRow.createEl("button", { text: "Tümünü Aç" });
		expandAllBtn.onclick = () => {
			const folders = this.app.vault
				.getAllLoadedFiles()
				.filter((f): f is TFolder => f instanceof TFolder && f.path !== "/");
			folders.forEach((f) => this.expandedFolders.add(f.path));
			this.updateGraph();
		};

		const collapseAllBtn = btnRow.createEl("button", { text: "Sadece Klasörler" });
		collapseAllBtn.onclick = () => {
			this.expandedFolders.clear();
			this.updateGraph();
		};

		// SVG tuvali
		this.svg = d3
			.select(this.graphEl)
			.append("svg")
			.attr("class", "fbg-svg");

		this.rootGroup = this.svg.append("g").attr("class", "fbg-root");

		const zoom = d3
			.zoom<SVGSVGElement, unknown>()
			.scaleExtent([0.15, 4])
			.on("zoom", (event) => {
				if (!this.rootGroup) return;
				this.currentZoom = event.transform.k;
				this.rootGroup.attr("transform", event.transform.toString());
				this.updateLabelOpacity();
			});

		this.svg.call(zoom);
		this.updateGraph();
	}

	private createToggle(
		parent: HTMLElement,
		labelText: string,
		initialValue: boolean,
		onChange: (val: boolean) => void
	) {
		const row = parent.createEl("label", { cls: "fbg-toggle-row" });
		const checkbox = row.createEl("input", { type: "checkbox" });
		checkbox.checked = initialValue;
		checkbox.onchange = () => onChange(checkbox.checked);
		row.createSpan({ text: labelText });
	}

	private updateLabelOpacity() {
		if (!this.rootGroup) return;
		const k = this.currentZoom;
		const opacity = k < 0.45 ? 0 : k < 0.75 ? (k - 0.45) / 0.3 : 1;
		this.rootGroup
			.selectAll<SVGTextElement, GraphNode>(".fbg-label")
			.style("opacity", String(opacity));
	}

	private buildGraphData(): { nodes: GraphNode[]; links: GraphLink[] } {
		const width = this.graphEl?.clientWidth || 800;
		const height = this.graphEl?.clientHeight || 600;
		const centerX = width / 2;
		const centerY = height / 2;

		const nodes: GraphNode[] = [];
		const links: GraphLink[] = [];
		const nodeMap = new Map<string, GraphNode>();
		const linkIds = new Set<string>();

		const addNode = (
			id: string,
			label: string,
			type: "folder" | "file" | "tag",
			path: string,
			parentId?: string
		) => {
			if (nodeMap.has(id)) return;
			const saved = this.nodePositions.get(id);
			const parentPos = parentId ? this.nodePositions.get(parentId) : undefined;

			// Yeni açılan düğümler ebeveyn klasörün içinden dışa doğru açılsın
			const x = saved
				? saved.x
				: parentPos
				? parentPos.x + (Math.random() - 0.5) * 30
				: centerX + (Math.random() - 0.5) * 200;
			const y = saved
				? saved.y
				: parentPos
				? parentPos.y + (Math.random() - 0.5) * 30
				: centerY + (Math.random() - 0.5) * 200;

			const radius = type === "folder" ? 7.5 : type === "tag" ? 5.5 : 5;
			const node: GraphNode = { id, label, type, path, radius, x, y };
			nodeMap.set(id, node);
			nodes.push(node);
		};

		const addLink = (
			source: string,
			target: string,
			kind: "hierarchy" | "tag" | "wikilink"
		) => {
			const id = `${source}->${target}`;
			if (linkIds.has(id) || source === target) return;
			linkIds.add(id);
			links.push({ id, source, target, kind });
		};

		const folders = this.app.vault
			.getAllLoadedFiles()
			.filter((f): f is TFolder => f instanceof TFolder && f.path !== "/");

		// 1. Klasör düğümleri
		for (const folder of folders) {
			const folderId = `folder:${folder.path}`;
			const parentId =
				folder.parent && folder.parent.path !== "/"
					? `folder:${folder.parent.path}`
					: undefined;

			addNode(folderId, folder.name, "folder", folder.path, parentId);
			if (parentId) {
				addLink(parentId, folderId, "hierarchy");
			}
		}

		// 2. Seçilen (açık) klasörlerin içindeki sayfalar ve etiketler
		const visibleFilePaths = new Set<string>();

		for (const folder of folders) {
			if (!this.expandedFolders.has(folder.path)) continue;
			const folderId = `folder:${folder.path}`;

			const mdFiles = folder.children.filter(
				(c): c is TFile => c instanceof TFile && c.extension === "md"
			);

			for (const file of mdFiles) {
				const fileId = `file:${file.path}`;
				const cache = this.app.metadataCache.getFileCache(file);
				const tags = cache ? getAllTags(cache) || [] : [];

				if (this.showFiles) {
					addNode(fileId, file.basename, "file", file.path, folderId);
					visibleFilePaths.add(file.path);
					addLink(folderId, fileId, "hierarchy");
				}

				if (this.showTags) {
					for (const tag of tags) {
						const tagId = `tag:${tag}`;
						addNode(tagId, tag, "tag", tag, folderId);

						if (this.showFiles) {
							addLink(fileId, tagId, "tag");
						} else {
							addLink(folderId, tagId, "tag");
						}
					}
				}
			}
		}

		// 3. Görünür sayfalar arasındaki [[wikilink]] bağlantıları
		if (this.showFiles && this.showWikilinks && visibleFilePaths.size > 0) {
			const resolvedLinks = this.app.metadataCache.resolvedLinks;
			for (const sourcePath of visibleFilePaths) {
				const targets = resolvedLinks[sourcePath];
				if (!targets) continue;
				for (const targetPath of Object.keys(targets)) {
					if (visibleFilePaths.has(targetPath)) {
						addLink(`file:${sourcePath}`, `file:${targetPath}`, "wikilink");
					}
				}
			}
		}

		return { nodes, links };
	}

	private updateGraph() {
		if (!this.rootGroup || !this.graphEl) return;

		// Mevcut düğüm konumlarını kaydet ki grafik zıplamasın
		if (this.simulation) {
			for (const n of this.simulation.nodes()) {
				if (n.x !== undefined && n.y !== undefined) {
					this.nodePositions.set(n.id, { x: n.x, y: n.y });
				}
			}
			this.simulation.stop();
		}

		const { nodes, links } = this.buildGraphData();
		const width = this.graphEl.clientWidth || 800;
		const height = this.graphEl.clientHeight || 600;

		this.rootGroup.selectAll("*").remove();

		// Komşuluk haritası (hover yapınca bağlı düğümleri parlatmak için)
		const adjacency = new Map<string, Set<string>>();
		for (const l of links) {
			const s = typeof l.source === "string" ? l.source : l.source.id;
			const t = typeof l.target === "string" ? l.target : l.target.id;
			if (!adjacency.has(s)) adjacency.set(s, new Set());
			if (!adjacency.has(t)) adjacency.set(t, new Set());
			adjacency.get(s)?.add(t);
			adjacency.get(t)?.add(s);
		}

		// Bağlantı çizgileri (ince ve oksuz - Obsidian stili)
		const linkSel = this.rootGroup
			.append("g")
			.attr("class", "fbg-links")
			.selectAll<SVGLineElement, GraphLink>("line")
			.data(links)
			.enter()
			.append("line")
			.attr("class", (d) => `fbg-link fbg-link-${d.kind}`);

		// Düğüm grupları
		const nodeSel = this.rootGroup
			.append("g")
			.attr("class", "fbg-nodes")
			.selectAll<SVGGElement, GraphNode>("g")
			.data(nodes, (d) => d.id)
			.enter()
			.append("g")
			.attr("class", (d) => {
				const expandedCls =
					d.type === "folder" && this.expandedFolders.has(d.path)
						? " fbg-expanded"
						: "";
				return `fbg-node fbg-node-${d.type}${expandedCls}`;
			});

		nodeSel
			.append("circle")
			.attr("r", (d) => d.radius)
			.attr("class", "fbg-circle");

		nodeSel
			.append("text")
			.attr("class", "fbg-label")
			.attr("dy", (d) => d.radius + 14)
			.attr("text-anchor", "middle")
			.text((d) => d.label);

		// Hover parlama efekti
		nodeSel
			.on("mouseenter", (_event, hovered) => {
				const neighbors = adjacency.get(hovered.id) || new Set<string>();
				nodeSel.classed(
					"fbg-dimmed",
					(d) => d.id !== hovered.id && !neighbors.has(d.id)
				);
				nodeSel.classed("fbg-hovered", (d) => d.id === hovered.id);
				linkSel.classed("fbg-link-active", (l) => {
					const s = (l.source as GraphNode).id;
					const t = (l.target as GraphNode).id;
					return s === hovered.id || t === hovered.id;
				});
				linkSel.classed("fbg-dimmed", (l) => {
					const s = (l.source as GraphNode).id;
					const t = (l.target as GraphNode).id;
					return s !== hovered.id && t !== hovered.id;
				});
			})
			.on("mouseleave", () => {
				nodeSel.classed("fbg-dimmed", false).classed("fbg-hovered", false);
				linkSel.classed("fbg-link-active", false).classed("fbg-dimmed", false);
			});

		// Tıklama: Klasörü aç/kapa, Dosyayı not olarak aç
		nodeSel.on("click", (event: MouseEvent, d) => {
			if (event.defaultPrevented) return;
			if (d.type === "folder") {
				if (this.expandedFolders.has(d.path)) {
					this.expandedFolders.delete(d.path);
				} else {
					this.expandedFolders.add(d.path);
				}
				this.updateGraph();
			} else if (d.type === "file") {
				const file = this.app.vault.getAbstractFileByPath(d.path);
				if (file instanceof TFile) {
					this.app.workspace.getLeaf(false).openFile(file);
				}
			}
		});

		// Canlı sürükleme fiziği (Obsidian Second Brain hareketi)
		const drag = d3
			.drag<SVGGElement, GraphNode>()
			.on("start", (event, d) => {
				if (!event.active && this.simulation) {
					this.simulation.alphaTarget(0.3).restart();
				}
				d.fx = d.x;
				d.fy = d.y;
			})
			.on("drag", (event, d) => {
				d.fx = event.x;
				d.fy = event.y;
			})
			.on("end", (event, d) => {
				if (!event.active && this.simulation) {
					this.simulation.alphaTarget(0);
				}
				d.fx = null;
				d.fy = null;
			});

		nodeSel.call(drag);

		// D3 Force fizik simülasyonu
		this.simulation = d3
			.forceSimulation<GraphNode>(nodes)
			.force(
				"link",
				d3
					.forceLink<GraphNode, GraphLink>(links)
					.id((d) => d.id)
					.distance((l) => (l.kind === "hierarchy" ? 95 : 75))
					.strength(0.7)
			)
			.force("charge", d3.forceManyBody().strength(-260))
			.force("center", d3.forceCenter(width / 2, height / 2).strength(0.08))
			.force("x", d3.forceX(width / 2).strength(0.03))
			.force("y", d3.forceY(height / 2).strength(0.03))
			.force(
				"collide",
				d3.forceCollide<GraphNode>().radius((d) => d.radius + 18)
			)
			.on("tick", () => {
				linkSel
					.attr("x1", (d) => (d.source as GraphNode).x ?? 0)
					.attr("y1", (d) => (d.source as GraphNode).y ?? 0)
					.attr("x2", (d) => (d.target as GraphNode).x ?? 0)
					.attr("y2", (d) => (d.target as GraphNode).y ?? 0);

				nodeSel.attr("transform", (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
			});

		this.updateLabelOpacity();
	}

	async onClose() {
		this.simulation?.stop();
		this.simulation = null;
	}
}
