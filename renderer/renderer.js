const Terminal = window.Terminal;
const FitAddon = window.FitAddon.FitAddon;

class TerminalManager {
    constructor() {
        this.workspaces = [];
        this.activeWorkspaceIndex = 0;
        this.panes = new Map();
        this.activePaneId = null;
        this.nextPaneId = 1;
        // Tree-based layout (binary tree for tiling)
        this.layoutTree = null;
        
        this.init();
    }
    
    init() {
        this.createWorkspace('Work 1');
        // Create initial split layout
        this.layoutTree = {
            type: 'split',
            direction: 'horizontal',
            children: [
                { type: 'leaf', paneId: null },
                { type: 'leaf', paneId: null }
            ]
        };
        
        this.createPaneForLeaf(this.findLeaf(this.layoutTree));
        this.createPaneForLeaf(this.findLeaf(this.layoutTree));
        
        this.setupEventListeners();
        this.setupKeyboardShortcuts();
        
        window.terminal.onData((data) => {
            const pane = this.panes.get(data.termId);
            if (pane && pane.xterm) {
                pane.xterm.write(data.data);
            }
        });
        
        window.terminal.onExit((data) => {
            const pane = this.panes.get(data.termId);
            if (pane) {
                pane.xterm.write('\r\n[Process exited]\r\n');
            }
        });
    }
    
    // Find first available leaf node
    findLeaf(node) {
        if (node.type === 'leaf') return node;
        if (node.children) {
            for (const child of node.children) {
                const leaf = this.findLeaf(child);
                if (leaf && leaf.paneId === null) return leaf;
            }
        }
        return null;
    }
    
    // Find leaf by paneId
    findLeafByPaneId(node, paneId) {
        if (node.type === 'leaf' && node.paneId === paneId) return node;
        if (node.children) {
            for (const child of node.children) {
                const found = this.findLeafByPaneId(child, paneId);
                if (found) return found;
            }
        }
        return null;
    }
    
    // Find parent of a node
    findParent(node, target, parent = null) {
        if (node === target) return parent;
        if (node.children) {
            for (const child of node.children) {
                const found = this.findParent(child, target, node);
                if (found) return found;
            }
        }
        return null;
    }
    
    createWorkspace(name) {
        const workspace = {
            id: `ws-${Date.now()}`,
            name: name || `Workspace ${this.workspaces.length + 1}`,
            panes: []
        };
        this.workspaces.push(workspace);
        this.renderTabs();
        return workspace;
    }
    
    deleteWorkspace(id) {
        if (this.workspaces.length <= 1) return;
        
        const index = this.workspaces.findIndex(w => w.id === id);
        if (index !== -1) {
            for (const termId of this.workspaces[index].panes) {
                this.closePane(termId);
            }
            this.workspaces.splice(index, 1);
            if (this.activeWorkspaceIndex >= this.workspaces.length) {
                this.activeWorkspaceIndex = this.workspaces.length - 1;
            }
            this.renderPanes();
            this.renderTabs();
        }
    }
    
    switchWorkspace(index) {
        if (index >= 0 && index < this.workspaces.length) {
            this.activeWorkspaceIndex = index;
            this.renderTabs();
            this.renderPanes();
        }
    }
    
    renderTabs() {
        const tabsContainer = document.getElementById('tabs');
        tabsContainer.innerHTML = '';
        
        this.workspaces.forEach((ws, index) => {
            const tab = document.createElement('div');
            tab.className = `tab ${index === this.activeWorkspaceIndex ? 'active' : ''}`;
            tab.innerHTML = `
                <span class="tab-title">${ws.name}</span>
                <span class="tab-close">×</span>
            `;
            
            tab.querySelector('.tab-title').onclick = () => this.switchWorkspace(index);
            tab.querySelector('.tab-close').onclick = (e) => {
                e.stopPropagation();
                this.deleteWorkspace(ws.id);
            };
            
            tabsContainer.appendChild(tab);
        });
    }
    
    async createPaneForLeaf(leaf) {
        if (!leaf || leaf.paneId) return null;
        
        const workspace = this.workspaces[this.activeWorkspaceIndex];
        if (!workspace) return;
        
        const termId = await window.terminal.create({});
        
        const container = document.createElement('div');
        container.className = 'terminal-pane';
        container.dataset.termId = termId.termId;
        
        const terminalContainer = document.createElement('div');
        terminalContainer.className = 'terminal-container';
        container.appendChild(terminalContainer);
        
        const xterm = new Terminal({
            cursorBlink: true,
            fontSize: 14,
            fontFamily: 'Consolas, "Cascadia Code", monospace',
            theme: {
                background: '#1e1e1e',
                foreground: '#cccccc',
                cursor: '#ffffff',
                selection: '#264f78'
            },
            scrollback: 10000,
            allowProposedApi: true
        });
        
        const fitAddon = new FitAddon();
        xterm.loadAddon(fitAddon);
        
        xterm.open(terminalContainer);
        
        xterm.onData((data) => {
            window.terminal.write(termId.termId, data);
        });
        
        xterm.onResize(({ cols, rows }) => {
            window.terminal.resize(termId.termId, cols, rows);
        });
        
        container.onclick = () => this.setActivePane(termId.termId);
        
        this.panes.set(termId.termId, {
            xterm,
            fitAddon,
            container,
            workspaceId: workspace.id,
            leafNode: leaf
        });
        
        leaf.paneId = termId.termId;
        workspace.panes.push(termId.termId);
        
        this.setActivePane(termId.termId);
        this.applyTiling();
        
        return termId.termId;
    }
    
    async createPane() {
        const workspace = this.workspaces[this.activeWorkspaceIndex];
        if (!workspace) return;
        
        // Find first empty leaf
        let leaf = this.findLeaf(this.layoutTree);
        
        // If no empty leaf, we need to split the active pane's leaf
        if (!leaf) {
            const activeLeaf = this.findLeafByPaneId(this.layoutTree, this.activePaneId);
            if (activeLeaf) {
                // Split the active pane
                this.splitActivePane();
                return;
            }
        }
        
        if (leaf) {
            await this.createPaneForLeaf(leaf);
        }
    }
    
    splitActivePane(direction = 'horizontal') {
        if (!this.activePaneId) return;
        
        const leaf = this.findLeafByPaneId(this.layoutTree, this.activePaneId);
        if (!leaf) return;
        
        const parent = this.findParent(this.layoutTree, leaf);
        
        if (!parent || parent.type !== 'split' || parent.direction !== direction) {
            // Need to create a new split node
            const newParent = {
                type: 'split',
                direction: direction,
                children: [leaf, { type: 'leaf', paneId: null }]
            };
            
            // Replace leaf with new parent
            if (parent) {
                const idx = parent.children.indexOf(leaf);
                parent.children[idx] = newParent;
            } else {
                this.layoutTree = newParent;
            }
            
            // Create pane in new leaf
            this.createPaneForLeaf(newParent.children[1]);
        } else {
            // Parent exists with same direction, add new leaf
            parent.children.push({ type: 'leaf', paneId: null });
            this.createPaneForLeaf(parent.children[parent.children.length - 1]);
        }
        
        this.applyTiling();
    }
    
    closePane(termId) {
        const pane = this.panes.get(termId);
        if (!pane) return;
        
        window.terminal.kill(termId);
        
        try {
            pane.xterm.dispose();
        } catch (e) {}
        
        pane.container.remove();
        this.panes.delete(termId);
        
        // Remove leaf from tree and simplify
        const leaf = this.findLeafByPaneId(this.layoutTree, termId);
        if (leaf) {
            this.removeLeafFromTree(leaf);
        }
        
        const workspace = this.workspaces[this.activeWorkspaceIndex];
        if (workspace) {
            const idx = workspace.panes.indexOf(termId);
            if (idx !== -1) {
                workspace.panes.splice(idx, 1);
            }
        }
        
        if (this.activePaneId === termId) {
            const panes = Array.from(this.panes.keys());
            this.activePaneId = panes.length > 0 ? panes[0] : null;
        }
        
        this.applyTiling();
    }
    
    findParent(node, target) {
        if (node.type !== 'split') return null;
        
        const idx = node.children.indexOf(target);
        if (idx !== -1) return node;
        
        for (const child of node.children) {
            const parent = this.findParent(child, target);
            if (parent) return parent;
        }
        
        return null;
    }
    
    removeLeafFromTree(leaf) {
        const parent = this.findParent(this.layoutTree, leaf);
        
        if (!parent) {
            // leaf is the root - check if there's another pane
            if (leaf.paneId === null) {
                this.layoutTree = { type: 'leaf', paneId: null };
            }
            return;
        }
        
        // Remove the leaf from parent's children
        const idx = parent.children.indexOf(leaf);
        if (idx !== -1) {
            parent.children.splice(idx, 1);
        }
        
        // If parent now has only one child, replace parent with that child
        if (parent.children.length === 1) {
            const remainingChild = parent.children[0];
            const grandParent = this.findParent(this.layoutTree, parent);
            
            if (grandParent) {
                const parentIdx = grandParent.children.indexOf(parent);
                grandParent.children[parentIdx] = remainingChild;
            } else {
                // Parent is root - replace with remaining child
                this.layoutTree = remainingChild;
            }
        } else if (parent.children.length === 0) {
            // Parent is empty - remove it too
            this.removeLeafFromTree(parent);
        }
    }
    
    setActivePane(termId) {
        this.panes.forEach((pane, id) => {
            pane.container.classList.toggle('active', id === termId);
        });
        this.activePaneId = termId;
        
        const pane = this.panes.get(termId);
        if (pane) {
            pane.xterm.focus();
        }
    }
    
    applyTiling() {
        const workspace = this.workspaces[this.activeWorkspaceIndex];
        if (!workspace || !this.layoutTree) return;
        
        const container = document.getElementById('terminals');
        container.innerHTML = '';
        
        // Get container dimensions
        const rect = container.getBoundingClientRect();
        const width = rect.width || 800;
        const height = rect.height || 600;
        
        // Recursively layout
        this.layoutNode(this.layoutTree, 0, 0, width, height);
    }
    
    layoutNode(node, x, y, w, h) {
        if (node.type === 'leaf') {
            if (node.paneId) {
                const pane = this.panes.get(node.paneId);
                if (pane) {
                    pane.container.style.left = `${x}px`;
                    pane.container.style.top = `${y}px`;
                    pane.container.style.width = `${w}px`;
                    pane.container.style.height = `${h}px`;
                    pane.container.style.position = 'absolute';
                    document.getElementById('terminals').appendChild(pane.container);
                    
                    setTimeout(() => {
                        pane.fitAddon.fit();
                    }, 0);
                }
            }
        } else if (node.type === 'split') {
            const children = node.children.filter(c => c.type === 'leaf' && c.paneId !== null || c.type === 'split');
            
            if (children.length === 0) return;
            
            if (node.direction === 'horizontal') {
                const paneWidth = w / children.length;
                children.forEach((child, i) => {
                    this.layoutNode(child, x + i * paneWidth, y, paneWidth, h);
                });
            } else {
                const paneHeight = h / children.length;
                children.forEach((child, i) => {
                    this.layoutNode(child, x, y + i * paneHeight, w, paneHeight);
                });
            }
        }
    }
    
    splitHorizontal() {
        // Split active pane horizontally (new pane to the right)
        this.splitActivePane('horizontal');
    }
    
    splitVertical() {
        // Split active pane vertically (new pane below)
        this.splitActivePane('vertical');
    }
    
    nextPane() {
        const panes = Array.from(this.panes.keys());
        if (panes.length === 0) return;
        
        const currentIndex = panes.indexOf(this.activePaneId);
        const nextIndex = (currentIndex + 1) % panes.length;
        this.setActivePane(panes[nextIndex]);
    }
    
    prevPane() {
        const panes = Array.from(this.panes.keys());
        if (panes.length === 0) return;
        
        const currentIndex = panes.indexOf(this.activePaneId);
        const prevIndex = (currentIndex - 1 + panes.length) % panes.length;
        this.setActivePane(panes[prevIndex]);
    }
    
    closeCurrentPane() {
        if (this.activePaneId) {
            this.closePane(this.activePaneId);
        }
    }
    
    nextWorkspace() {
        const nextIndex = (this.activeWorkspaceIndex + 1) % this.workspaces.length;
        this.switchWorkspace(nextIndex);
    }
    
    prevWorkspace() {
        const prevIndex = (this.activeWorkspaceIndex - 1 + this.workspaces.length) % this.workspaces.length;
        this.switchWorkspace(prevIndex);
    }
    
    setupEventListeners() {
        document.getElementById('add-tab').onclick = () => {
            this.createWorkspace();
            this.switchWorkspace(this.workspaces.length - 1);
        };
        
        window.addEventListener('resize', () => {
            setTimeout(() => {
                this.panes.forEach(pane => {
                    pane.fitAddon.fit();
                });
                this.applyTiling();
            }, 100);
        });
    }
    
    setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            const key = e.key.toLowerCase();
            const ctrl = e.ctrlKey;
            const shift = e.shiftKey;
            
            // Ctrl+Shift+D - Split horizontal
            if (ctrl && shift && key === 'd') {
                e.preventDefault();
                e.stopPropagation();
                this.splitHorizontal();
                return;
            }
            
            // Ctrl+Shift+S - Split vertical
            if (ctrl && shift && key === 's') {
                e.preventDefault();
                e.stopPropagation();
                this.splitVertical();
                return;
            }
            
            // Ctrl+] - Next pane
            if (ctrl && key === ']') {
                e.preventDefault();
                e.stopPropagation();
                this.nextPane();
                return;
            }
            
            // Ctrl+[ - Previous pane
            if (ctrl && key === '[') {
                e.preventDefault();
                e.stopPropagation();
                this.prevPane();
                return;
            }
            
            // Ctrl+W - Close pane
            if (ctrl && key === 'w') {
                e.preventDefault();
                e.stopPropagation();
                this.closeCurrentPane();
                return;
            }
            
            // Ctrl+T - New workspace
            if (ctrl && key === 't') {
                e.preventDefault();
                e.stopPropagation();
                this.createWorkspace();
                this.switchWorkspace(this.workspaces.length - 1);
                return;
            }
            
            // Ctrl+Tab - Next workspace
            if (ctrl && !shift && key === 'tab') {
                e.preventDefault();
                e.stopPropagation();
                this.nextWorkspace();
                return;
            }
            
            // Ctrl+Shift+Tab - Previous workspace
            if (ctrl && shift && key === 'tab') {
                e.preventDefault();
                e.stopPropagation();
                this.prevWorkspace();
                return;
            }
        }, true);
    }
    
    renderPanes() {
        this.applyTiling();
    }
}

let terminalManager;

document.addEventListener('DOMContentLoaded', async () => {
    const shell = await window.terminal.getShell();
    console.log('[Renderer] Using shell:', shell);
    terminalManager = new TerminalManager();
});
