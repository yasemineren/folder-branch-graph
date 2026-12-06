import { ItemView, WorkspaceLeaf, TFolder, TFile, getAllTags, setIcon } from "obsidian";
import * as d3 from "d3";

export const VIEW_TYPE_FOLDER_GRAPH = "folder-branch-graph-view";

interface GraphNode extends d3.SimulationNodeDatum {
	id: string;
	label: string;
	type: "folder" | "file" | "attachment" | "tag" | "unresolved";
	path: string;
	baseRadius: number;
	tags?: string[];
}

interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
	id: string;
	source: string | GraphNode;
	target: string | GraphNode;
	kind: "hierarchy" | "tag" | "wikilink";
}

interface ColorGroup {
	query: string;
	color: string;
}

interface GraphSettings {
	// Filtreler
	searchQuery: string;
	showFiles: boolean;
	showTags: boolean;
	showAttachments: boolean;
	existingOnly: boolean;
	showOrphans: boolean;
	// Gruplar
	groups: ColorGroup[];
	// Göster
	showArrows: boolean;
	textFadeThreshold: number;
	nodeSize: number;
	lineThickness: number;
	// Güçler
	centerForce: number;
	repelForce: number;
	linkForce: number;
	linkDistance: number;
}

const DEFAULT_SETTINGS: GraphSettings = {
	searchQuery: "",
	showFiles: true,
	showTags: true,
	showAttachments: false,
	existingOnly: true,
	showOrphans: true,
	groups: [],
	showArrows: false,
	textFadeThreshold: 0.0,
	nodeSize: 1.0,
	lineThickness: 1.0,
	centerForce: 0.52,
	repelForce: 10.0,
	linkForce: 1.0,
	linkDistance: 250,
};

export class FolderBranchGraphView extends ItemView {
	private simulation: d3.Simulation<GraphNode, GraphLink> | null = null;
	private svg: d3.Selection<SVGSVGElement, unknown, null, undefined> | null = null;
	private rootGroup: d3.Selection<SVGGElement, unknown, null, undefined> | null = null;
	private graphEl: HTMLElement | null = null;
	private panelEl: HTMLElement | null = null;
	private openBtnEl: HTMLElement | null = null;

	private expandedFolders: Set<string> = new Set();
	private nodePositions: Map<string, { x: number; y: number }> = new Map();

	private settings: GraphSettings = this.cloneDefaults();
	private currentZoom = 1;
	private panelOpen = true;
	private openSections: Set<string> = new Set(["filters"]);
	private animateTimer: number | null = null;

	// Canlı kuvvet referansları
	private linkForceObj: d3.ForceLink<GraphNode, GraphLink> | null = null;
	private chargeForceObj: d3.ForceManyBody<GraphNode> | null = null;
	private xForceObj: d3.ForceX<GraphNode> | null = null;
	private yForceObj: d3.ForceY<GraphNode> | null = null;

	constructor(leaf: WorkspaceLeaf) {
		super(leaf);
	}

	private cloneDefaults(): GraphSettings {
		return { ...DEFAULT_SETTINGS, groups: [] };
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

		// Panel kapalıyken sağ üstte görünen ayarlar ikonu
		this.openBtnEl = container.createEl("button", {
			cls: "fbg-open-panel-btn",
			attr: { "aria-label": "Grafik Ayarları" },
		});
		setIcon(this.openBtnEl, "settings");
		this.openBtnEl.onclick = () => {
			this.panelOpen = true;
			this.syncPanelVisibility();
		};

		// Yüzen Obsidian tarzı ayar paneli
		this.panelEl = container.createDiv({ cls: "fbg-panel" });
		this.renderControlPanel();
		this.syncPanelVisibility();

		// SVG tuvali ve ok tanımı
		this.svg = d3.select(this.graphEl).append("svg").attr("class", "fbg-svg");

		const defs = this.svg.append("defs");
		defs
			.append("marker")
			.attr("id", "fbg-arrowhead")
			.attr("viewBox", "0 -4 8 8")
			.attr("refX", 14)
			.attr("refY", 0)
			.attr("markerWidth", 6)
			.attr("markerHeight", 6)
			.attr("orient", "auto")
			.append("path")
			.attr("d", "M0,-3.5L7,0L0,3.5")
			.attr("class", "fbg-arrow-path");

		this.rootGroup = this.svg.append("g").attr("class", "fbg-root");

		const zoom = d3
			.zoom<SVGSVGElement, unknown>()
			.scaleExtent([0.1, 5])
			.on("zoom", (event) => {
				if (!this.rootGroup) return;
				this.currentZoom = event.transform.k;
				this.rootGroup.attr("transform", event.transform.toString());
				this.applyVisualStyles();
			});

		this.svg.call(zoom);
		this.updateGraph();
	}

	private syncPanelVisibility() {
		if (!this.panelEl || !this.openBtnEl) return;
		this.panelEl.style.display = this.panelOpen ? "block" : "none";
		this.openBtnEl.style.display = this.panelOpen ? "none" : "flex";
	}

	private renderControlPanel() {
		if (!this.panelEl) return;
		this.panelEl.empty();

		// 1. FİLTRELER
		const filtersBody = this.createAccordion("filters", "Filtreler", true);

		const searchWrap = filtersBody.createDiv({ cls: "fbg-search-wrap" });
		const searchIcon = searchWrap.createSpan({ cls: "fbg-search-icon" });
		setIcon(searchIcon, "search");
		const searchInput = searchWrap.createEl("input", {
			type: "text",
			placeholder: "Klasörlerde ara...",
			cls: "fbg-search-input",
			value: this.settings.searchQuery,
		});
		searchInput.oninput = () => {
			this.settings.searchQuery = searchInput.value;
			this.updateGraph();
		};

		this.createSwitch(filtersBody, "Sayfalar (tıklayınca)", this.settings.showFiles, (v) => {
			this.settings.showFiles = v;
			this.updateGraph();
		});
		this.createSwitch(filtersBody, "Etiketler", this.settings.showTags, (v) => {
			this.settings.showTags = v;
			this.updateGraph();
		});
		this.createSwitch(filtersBody, "Ekler", this.settings.showAttachments, (v) => {
			this.settings.showAttachments = v;
			this.updateGraph();
		});
		this.createSwitch(
			filtersBody,
			"Yalnızca mevcut dosyalar",
			this.settings.existingOnly,
			(v) => {
				this.settings.existingOnly = v;
				this.updateGraph();
			}
		);
		this.createSwitch(filtersBody, "Bağlantısızlar", this.settings.showOrphans, (v) => {
			this.settings.showOrphans = v;
			this.updateGraph();
		});

		const folderActions = filtersBody.createDiv({ cls: "fbg-action-row" });
		const expandAll = folderActions.createEl("button", {
			text: "Tümünü Aç",
			cls: "fbg-btn-small",
		});
		expandAll.onclick = () => {
			this.app.vault
				.getAllLoadedFiles()
				.filter((f): f is TFolder => f instanceof TFolder && f.path !== "/")
				.forEach((f) => this.expandedFolders.add(f.path));
			this.updateGraph();
		};
		const collapseAll = folderActions.createEl("button", {
			text: "Sadece Klasörler",
			cls: "fbg-btn-small",
		});
		collapseAll.onclick = () => {
			this.expandedFolders.clear();
			this.updateGraph();
		};

		// 2. GRUPLAR
		const groupsBody = this.createAccordion("groups", "Gruplar", false);
		const groupList = groupsBody.createDiv({ cls: "fbg-group-list" });

		const renderGroups = () => {
			groupList.empty();
			this.settings.groups.forEach((grp, idx) => {
				const row = groupList.createDiv({ cls: "fbg-group-row" });
				const qInput = row.createEl("input", {
					type: "text",
					placeholder: "path: veya #etiket",
					cls: "fbg-group-input",
					value: grp.query,
				});
				qInput.oninput = () => {
					grp.query = qInput.value;
					this.applyGroupColors();
				};

				const colorInput = row.createEl("input", {
					type: "color",
					cls: "fbg-color-picker",
					value: grp.color,
				});
				colorInput.oninput = () => {
					grp.color = colorInput.value;
					this.applyGroupColors();
				};

				const delBtn = row.createEl("button", { cls: "fbg-icon-btn" });
				setIcon(delBtn, "x");
				delBtn.onclick = () => {
					this.settings.groups.splice(idx, 1);
					renderGroups();
					this.applyGroupColors();
				};
			});
		};
		renderGroups();

		const addGroupBtn = groupsBody.createEl("button", {
			text: "Yeni grup",
			cls: "fbg-btn-full",
		});
		addGroupBtn.onclick = () => {
			const palette = ["#e05252", "#e09f3e", "#44cf6e", "#3b82f6", "#a855f7", "#ec4899"];
			const nextColor = palette[this.settings.groups.length % palette.length];
			this.settings.groups.push({ query: "", color: nextColor });
			renderGroups();
		};

		// 3. GÖSTER
		const displayBody = this.createAccordion("display", "Göster", false);

		this.createSwitch(displayBody, "Oklar", this.settings.showArrows, (v) => {
			this.settings.showArrows = v;
			this.applyVisualStyles();
		});

		this.createSlider(
			displayBody,
			"Metin solma eşiği",
			-3,
			3,
			0.1,
			this.settings.textFadeThreshold,
			2,
			(v) => {
				this.settings.textFadeThreshold = v;
				this.applyVisualStyles();
			}
		);

		this.createSlider(
			displayBody,
			"Düğüm Boyutu",
			0.3,
			3.0,
			0.05,
			this.settings.nodeSize,
			2,
			(v) => {
				this.settings.nodeSize = v;
				this.applyVisualStyles();
			}
		);

		this.createSlider(
			displayBody,
			"Bağlantı kalınlığı",
			0.3,
			4.0,
			0.05,
			this.settings.lineThickness,
			2,
			(v) => {
				this.settings.lineThickness = v;
				this.applyVisualStyles();
			}
		);

		const animWrap = displayBody.createDiv({ cls: "fbg-anim-wrap" });
		const animBtn = animWrap.createEl("button", {
			text: "Hareketlendirmek",
			cls: "fbg-btn-animate",
		});
		animBtn.onclick = () => this.runTimelapseAnimation();

		// 4. GÜÇLER
		const forcesBody = this.createAccordion("forces", "Güçler", false);

		this.createSlider(
			forcesBody,
			"Merkez gücü",
			0,
			1,
			0.02,
			this.settings.centerForce,
			2,
			(v) => {
				this.settings.centerForce = v;
				this.applyForceParams();
			}
		);

		this.createSlider(
			forcesBody,
			"İtme kuvveti",
			0,
			20,
			0.5,
			this.settings.repelForce,
			2,
			(v) => {
				this.settings.repelForce = v;
				this.applyForceParams();
			}
		);

		this.createSlider(
			forcesBody,
			"Bağlantı gücü",
			0,
			1,
			0.02,
			this.settings.linkForce,
			2,
			(v) => {
				this.settings.linkForce = v;
				this.applyForceParams();
			}
		);

		this.createSlider(
			forcesBody,
			"Bağlantı mesafesi",
			30,
			500,
			10,
			this.settings.linkDistance,
			0,
			(v) => {
				this.settings.linkDistance = v;
				this.applyForceParams();
			}
		);
	}

	private createAccordion(
		key: string,
		title: string,
		withHeaderActions: boolean
	): HTMLElement {
		const section = this.panelEl!.createDiv({ cls: "fbg-section" });
		const header = section.createDiv({ cls: "fbg-section-header" });
		const titleWrap = header.createDiv({ cls: "fbg-section-title-wrap" });
		const chevron = titleWrap.createSpan({ cls: "fbg-chevron" });
		titleWrap.createSpan({ text: title, cls: "fbg-section-title" });

		const body = section.createDiv({ cls: "fbg-section-body" });

		const syncState = () => {
			const isOpen = this.openSections.has(key);
			body.style.display = isOpen ? "flex" : "none";
			chevron.empty();
			setIcon(chevron, isOpen ? "chevron-down" : "chevron-right");
		};
		syncState();

		titleWrap.onclick = () => {
			if (this.openSections.has(key)) {
				this.openSections.delete(key);
			} else {
				this.openSections.add(key);
			}
			syncState();
		};

		if (withHeaderActions) {
			const actions = header.createDiv({ cls: "fbg-header-actions" });

			const resetBtn = actions.createEl("button", {
				cls: "fbg-icon-btn",
				attr: { "aria-label": "Varsayılanlara Sıfırla" },
			});
			setIcon(resetBtn, "rotate-ccw");
			resetBtn.onclick = (e) => {
				e.stopPropagation();
				this.settings = this.cloneDefaults();
				this.renderControlPanel();
				this.updateGraph();
			};

			const closeBtn = actions.createEl("button", {
				cls: "fbg-icon-btn",
				attr: { "aria-label": "Paneli Kapat" },
			});
			setIcon(closeBtn, "x");
			closeBtn.onclick = (e) => {
				e.stopPropagation();
				this.panelOpen = false;
				this.syncPanelVisibility();
			};
		}

		return body;
	}

	private createSwitch(
		parent: HTMLElement,
		label: string,
		initialValue: boolean,
		onChange: (val: boolean) => void
	) {
		const row = parent.createDiv({ cls: "fbg-setting-row" });
		row.createSpan({ text: label, cls: "fbg-setting-label" });

		const switchEl = row.createEl("label", { cls: "fbg-switch" });
		const input = switchEl.createEl("input", { type: "checkbox" });
		input.checked = initialValue;
		switchEl.createSpan({ cls: "fbg-switch-slider" });

		input.onchange = () => onChange(input.checked);
	}

	private createSlider(
		parent: HTMLElement,
		label: string,
		min: number,
		max: number,
		step: number,
		initialValue: number,
		decimals: number,
		onChange: (val: number) => void
	) {
		const wrap = parent.createDiv({ cls: "fbg-slider-block" });
		wrap.createDiv({ text: label, cls: "fbg-setting-label" });

		const row = wrap.createDiv({ cls: "fbg-slider-row" });
		const valSpan = row.createSpan({
			text: initialValue.toFixed(decimals),
			cls: "fbg-slider-val",
		});
		const input = row.createEl("input", {
			type: "range",
			cls: "fbg-slider",
			attr: {
				min: String(min),
				max: String(max),
				step: String(step),
			},
		});
		input.value = String(initialValue);

		input.oninput = () => {
			const num = parseFloat(input.value);
			valSpan.setText(num.toFixed(decimals));
			onChange(num);
		};
	}

	private getGroupColor(node: GraphNode): string | null {
		for (const grp of this.settings.groups) {
			const q = grp.query.trim().toLowerCase();
			if (!q) continue;
			if (q.startsWith("path:")) {
				const target = q.slice(5).trim();
				if (target && node.path.toLowerCase().includes(target)) return grp.color;
			} else if (q.startsWith("#")) {
				if (node.type === "tag" && node.label.toLowerCase().includes(q)) return grp.color;
				if (node.tags && node.tags.some((t) => t.toLowerCase().includes(q))) {
					return grp.color;
				}
			} else {
				if (
					node.label.toLowerCase().includes(q) ||
					node.path.toLowerCase().includes(q)
				) {
					return grp.color;
				}
			}
		}
		return null;
	}

	private applyGroupColors() {
		if (!this.rootGroup) return;
		this.rootGroup
			.selectAll<SVGCircleElement, GraphNode>(".fbg-circle")
			.style("fill", (d) => this.getGroupColor(d) || "");
	}

	private applyVisualStyles() {
		if (!this.rootGroup) return;

		// Düğüm boyutu
		this.rootGroup
			.selectAll<SVGCircleElement, GraphNode>(".fbg-circle")
			.attr("r", (d) => d.baseRadius * this.settings.nodeSize);

		// Etiket konumu ve metin solma eşiği
		const fadePoint = Math.max(0.15, 0.75 + this.settings.textFadeThreshold * 0.25);
		const opacity =
			this.currentZoom >= fadePoint
				? 1
				: Math.max(0, (this.currentZoom - (fadePoint - 0.3)) / 0.3);

		this.rootGroup
			.selectAll<SVGTextElement, GraphNode>(".fbg-label")
			.attr("dy", (d) => d.baseRadius * this.settings.nodeSize + 13)
			.style("opacity", String(opacity));

		// Bağlantı kalınlığı ve oklar
		this.rootGroup
			.selectAll<SVGLineElement, GraphLink>(".fbg-link")
			.style("stroke-width", `${this.settings.lineThickness}px`)
			.attr("marker-end", this.settings.showArrows ? "url(#fbg-arrowhead)" : null);

		this.applyGroupColors();
	}

	private applyForceParams() {
		if (!this.simulation || !this.graphEl) return;
		const centerStrength = this.settings.centerForce * 0.12;
		const repelStrength = -this.settings.repelForce * 28;

		this.xForceObj?.strength(centerStrength);
		this.yForceObj?.strength(centerStrength);
		this.chargeForceObj?.strength(repelStrength);
		this.linkForceObj
			?.distance(this.settings.linkDistance * 0.45)
			.strength(this.settings.linkForce * 0.8);

		this.simulation.alpha(0.35).restart();
	}

	private runTimelapseAnimation() {
		if (!this.rootGroup) return;
		if (this.animateTimer !== null) {
			window.clearInterval(this.animateTimer);
			this.animateTimer = null;
		}

		const nodeEls = this.rootGroup.selectAll<SVGGElement, GraphNode>(".fbg-node");
		const linkEls = this.rootGroup.selectAll<SVGLineElement, GraphLink>(".fbg-link");
		const allNodes = nodeEls.data();
		if (allNodes.length === 0) return;

		const revealed = new Set<string>();
		nodeEls.style("visibility", "hidden");
		linkEls.style("visibility", "hidden");

		let index = 0;
		const stepMs = Math.max(40, Math.min(220, Math.floor(2500 / allNodes.length)));

		this.animateTimer = window.setInterval(() => {
			if (index >= allNodes.length) {
				if (this.animateTimer !== null) {
					window.clearInterval(this.animateTimer);
					this.animateTimer = null;
				}
				return;
			}
			revealed.add(allNodes[index].id);
			index++;

			nodeEls.style("visibility", (d) => (revealed.has(d.id) ? "visible" : "hidden"));
			linkEls.style("visibility", (l) => {
				const s = (l.source as GraphNode).id;
				const t = (l.target as GraphNode).id;
				return revealed.has(s) && revealed.has(t) ? "visible" : "hidden";
			});
			this.simulation?.alpha(0.15).restart();
		}, stepMs);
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
			type: GraphNode["type"],
			path: string,
			parentId?: string,
			tags?: string[]
		) => {
			if (nodeMap.has(id)) return;
			const saved = this.nodePositions.get(id);
			const parentPos = parentId ? this.nodePositions.get(parentId) : undefined;

			const x = saved
				? saved.x
				: parentPos
				? parentPos.x + (Math.random() - 0.5) * 35
				: centerX + (Math.random() - 0.5) * 220;
			const y = saved
				? saved.y
				: parentPos
				? parentPos.y + (Math.random() - 0.5) * 35
				: centerY + (Math.random() - 0.5) * 220;

			const baseRadius =
				type === "folder" ? 7.5 : type === "tag" ? 5.5 : type === "attachment" ? 4.5 : 5;

			const node: GraphNode = { id, label, type, path, baseRadius, tags, x, y };
			nodeMap.set(id, node);
			nodes.push(node);
		};

		const addLink = (source: string, target: string, kind: GraphLink["kind"]) => {
			const id = `${source}->${target}`;
			if (linkIds.has(id) || source === target) return;
			linkIds.add(id);
			links.push({ id, source, target, kind });
		};

		const folders = this.app.vault
			.getAllLoadedFiles()
			.filter((f): f is TFolder => f instanceof TFolder && f.path !== "/");

		for (const folder of folders) {
			const folderId = `folder:${folder.path}`;
			const parentId =
				folder.parent && folder.parent.path !== "/"
					? `folder:${folder.parent.path}`
					: undefined;

			addNode(folderId, folder.name, "folder", folder.path, parentId);
			if (parentId) addLink(parentId, folderId, "hierarchy");
		}

		const visibleFilePaths = new Set<string>();

		for (const folder of folders) {
			if (!this.expandedFolders.has(folder.path)) continue;
			const folderId = `folder:${folder.path}`;

			for (const child of folder.children) {
				if (!(child instanceof TFile)) continue;

				if (child.extension === "md") {
					const fileId = `file:${child.path}`;
					const cache = this.app.metadataCache.getFileCache(child);
					const tags = cache ? getAllTags(cache) || [] : [];

					if (this.settings.showFiles) {
						addNode(fileId, child.basename, "file", child.path, folderId, tags);
						visibleFilePaths.add(child.path);
						addLink(folderId, fileId, "hierarchy");
					}

					if (this.settings.showTags) {
						for (const tag of tags) {
							const tagId = `tag:${tag}`;
							addNode(tagId, tag, "tag", tag, folderId);
							if (this.settings.showFiles) {
								addLink(fileId, tagId, "tag");
							} else {
								addLink(folderId, tagId, "tag");
							}
						}
					}
				} else if (this.settings.showAttachments) {
					const attId = `att:${child.path}`;
					addNode(attId, child.name, "attachment", child.path, folderId);
					addLink(folderId, attId, "hierarchy");
				}
			}
		}

		// Görünür notlar arası [[wikilink]] bağlantıları
		if (this.settings.showFiles && visibleFilePaths.size > 0) {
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

			// "Yalnızca mevcut dosyalar" kapalıysa oluşturulmamış (hayalet) linkleri de göster
			if (!this.settings.existingOnly) {
				const unresolvedLinks = this.app.metadataCache.unresolvedLinks;
				for (const sourcePath of visibleFilePaths) {
					const targets = unresolvedLinks[sourcePath];
					if (!targets) continue;
					for (const targetName of Object.keys(targets)) {
						const ghostId = `unresolved:${targetName}`;
						addNode(ghostId, targetName, "unresolved", targetName, `file:${sourcePath}`);
						addLink(`file:${sourcePath}`, ghostId, "wikilink");
					}
				}
			}
		}

		// Arama filtresi
		let filteredNodes = nodes;
		let filteredLinks = links;
		const q = this.settings.searchQuery.trim().toLowerCase();
		if (q) {
			const matchedIds = new Set(
				nodes
					.filter(
						(n) =>
							n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)
					)
					.map((n) => n.id)
			);
			filteredNodes = nodes.filter((n) => matchedIds.has(n.id));
			filteredLinks = links.filter(
				(l) =>
					matchedIds.has(l.source as string) && matchedIds.has(l.target as string)
			);
		}

		// Bağlantısızlar (orphans) filtresi
		if (!this.settings.showOrphans) {
			const connectedIds = new Set<string>();
			for (const l of filteredLinks) {
				connectedIds.add(l.source as string);
				connectedIds.add(l.target as string);
			}
			filteredNodes = filteredNodes.filter((n) => connectedIds.has(n.id));
		}

		return { nodes: filteredNodes, links: filteredLinks };
	}

	private updateGraph() {
		if (!this.rootGroup || !this.graphEl) return;

		if (this.animateTimer !== null) {
			window.clearInterval(this.animateTimer);
			this.animateTimer = null;
		}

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

		const adjacency = new Map<string, Set<string>>();
		for (const l of links) {
			const s = l.source as string;
			const t = l.target as string;
			if (!adjacency.has(s)) adjacency.set(s, new Set());
			if (!adjacency.has(t)) adjacency.set(t, new Set());
			adjacency.get(s)?.add(t);
			adjacency.get(t)?.add(s);
		}

		const linkSel = this.rootGroup
			.append("g")
			.attr("class", "fbg-links")
			.selectAll<SVGLineElement, GraphLink>("line")
			.data(links)
			.enter()
			.append("line")
			.attr("class", (d) => `fbg-link fbg-link-${d.kind}`);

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
			.attr("r", (d) => d.baseRadius * this.settings.nodeSize)
			.attr("class", "fbg-circle");

		nodeSel
			.append("text")
			.attr("class", "fbg-label")
			.attr("dy", (d) => d.baseRadius * this.settings.nodeSize + 13)
			.attr("text-anchor", "middle")
			.text((d) => d.label);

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

		nodeSel.on("click", (event: MouseEvent, d) => {
			if (event.defaultPrevented) return;
			if (d.type === "folder") {
				if (this.expandedFolders.has(d.path)) {
					this.expandedFolders.delete(d.path);
				} else {
					this.expandedFolders.add(d.path);
				}
				this.updateGraph();
			} else if (d.type === "file" || d.type === "attachment") {
				const file = this.app.vault.getAbstractFileByPath(d.path);
				if (file instanceof TFile) {
					this.app.workspace.getLeaf(false).openFile(file);
				}
			}
		});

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

		const centerStrength = this.settings.centerForce * 0.12;
		this.linkForceObj = d3
			.forceLink<GraphNode, GraphLink>(links)
			.id((d) => d.id)
			.distance(this.settings.linkDistance * 0.45)
			.strength(this.settings.linkForce * 0.8);
		this.chargeForceObj = d3
			.forceManyBody<GraphNode>()
			.strength(-this.settings.repelForce * 28);
		this.xForceObj = d3.forceX<GraphNode>(width / 2).strength(centerStrength);
		this.yForceObj = d3.forceY<GraphNode>(height / 2).strength(centerStrength);

		this.simulation = d3
			.forceSimulation<GraphNode>(nodes)
			.force("link", this.linkForceObj)
			.force("charge", this.chargeForceObj)
			.force("x", this.xForceObj)
			.force("y", this.yForceObj)
			.force(
				"collide",
				d3.forceCollide<GraphNode>().radius((d) => d.baseRadius * this.settings.nodeSize + 14)
			)
			.on("tick", () => {
				linkSel
					.attr("x1", (d) => (d.source as GraphNode).x ?? 0)
					.attr("y1", (d) => (d.source as GraphNode).y ?? 0)
					.attr("x2", (d) => (d.target as GraphNode).x ?? 0)
					.attr("y2", (d) => (d.target as GraphNode).y ?? 0);

				nodeSel.attr("transform", (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
			});

		this.applyVisualStyles();
	}

	async onClose() {
		if (this.animateTimer !== null) {
			window.clearInterval(this.animateTimer);
			this.animateTimer = null;
		}
		this.simulation?.stop();
		this.simulation = null;
	}
}
