// RPG 地图编辑器 - 核心逻辑
(function() {
    'use strict';

    // ========== 地形定义 ==========
    const TERRAINS = {
        empty: { id: 0, name: '空', color: 'transparent' },
        grass: { id: 1, name: '草地', color: '#7cb342' },
        water: { id: 2, name: '水', color: '#4fc3f7' },
        mountain: { id: 3, name: '山', color: '#9e9e9e' },
        forest: { id: 4, name: '森林', color: '#388e3c' },
        road: { id: 5, name: '道路', color: '#a1887f' }
    };

    const TERRAIN_BY_ID = {};
    Object.keys(TERRAINS).forEach(key => {
        TERRAIN_BY_ID[TERRAINS[key].id] = { key, ...TERRAINS[key] };
    });

    // ========== 编辑器状态 ==========
    const state = {
        mapWidth: 20,
        mapHeight: 15,
        tileSize: 32,
        showGrid: true,
        currentTerrain: 'grass',
        currentLayerIndex: 0,
        layers: [],
        zoom: 1,
        panX: 0,
        panY: 0,
        isDrawing: false,
        isPanning: false,
        isErasing: false,
        spacePressed: false,
        lastTile: { x: -1, y: -1 },
        history: [],
        historyIndex: -1,
        maxHistory: 50,
        pendingChanges: null
    };

    // ========== DOM 元素 ==========
    const dom = {
        mainCanvas: document.getElementById('mainCanvas'),
        mainCtx: null,
        minimapCanvas: document.getElementById('minimapCanvas'),
        minimapCtx: null,
        canvasContainer: document.getElementById('canvasContainer'),
        terrainPicker: document.getElementById('terrainPicker'),
        layerList: document.getElementById('layerList'),
        undoBtn: document.getElementById('undoBtn'),
        redoBtn: document.getElementById('redoBtn'),
        clearBtn: document.getElementById('clearBtn'),
        exportBtn: document.getElementById('exportBtn'),
        importBtn: document.getElementById('importBtn'),
        importFile: document.getElementById('importFile'),
        addLayerBtn: document.getElementById('addLayerBtn'),
        applySizeBtn: document.getElementById('applySizeBtn'),
        mapWidthInput: document.getElementById('mapWidth'),
        mapHeightInput: document.getElementById('mapHeight'),
        tileSizeInput: document.getElementById('tileSize'),
        showGridInput: document.getElementById('showGrid'),
        statusInfo: document.getElementById('statusInfo'),
        minimapContainer: document.getElementById('minimapContainer')
    };

    dom.mainCtx = dom.mainCanvas.getContext('2d');
    dom.minimapCtx = dom.minimapCanvas.getContext('2d');

    // ========== 初始化 ==========
    function init() {
        createInitialLayers();
        setupCanvas();
        setupEventListeners();
        render();
        updateUI();
        saveState();
    }

    function createInitialLayers() {
        state.layers = [
            createLayer('地面层', 'ground'),
            createLayer('对象层', 'objects')
        ];
        state.currentLayerIndex = 0;
    }

    function createLayer(name, type) {
        const data = new Array(state.mapHeight);
        for (let y = 0; y < state.mapHeight; y++) {
            data[y] = new Array(state.mapWidth).fill(0);
        }
        return {
            id: Date.now() + Math.random(),
            name,
            type,
            data,
            visible: true,
            locked: false
        };
    }

    function setupCanvas() {
        const containerRect = dom.canvasContainer.getBoundingClientRect();
        dom.mainCanvas.width = containerRect.width;
        dom.mainCanvas.height = containerRect.height;

        const minimapSize = Math.min(180, state.mapWidth * 4, state.mapHeight * 4);
        dom.minimapCanvas.width = minimapSize;
        dom.minimapCanvas.height = minimapSize;

        centerCanvas();
    }

    function centerCanvas() {
        const containerRect = dom.canvasContainer.getBoundingClientRect();
        const mapPixelWidth = state.mapWidth * state.tileSize * state.zoom;
        const mapPixelHeight = state.mapHeight * state.tileSize * state.zoom;
        state.panX = (containerRect.width - mapPixelWidth) / 2;
        state.panY = (containerRect.height - mapPixelHeight) / 2;
    }

    // ========== 事件监听 ==========
    function setupEventListeners() {
        // 地形选择
        dom.terrainPicker.querySelectorAll('.terrain-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                setTerrain(btn.dataset.terrain);
            });
        });

        // 撤销重做
        dom.undoBtn.addEventListener('click', undo);
        dom.redoBtn.addEventListener('click', redo);

        // 清空
        dom.clearBtn.addEventListener('click', clearCurrentLayer);

        // 导入导出
        dom.exportBtn.addEventListener('click', exportMap);
        dom.importBtn.addEventListener('click', () => dom.importFile.click());
        dom.importFile.addEventListener('change', importMap);

        // 图层
        dom.addLayerBtn.addEventListener('click', addLayer);

        // 尺寸设置
        dom.applySizeBtn.addEventListener('click', applyMapSize);
        dom.showGridInput.addEventListener('change', (e) => {
            state.showGrid = e.target.checked;
            render();
        });

        // 画布鼠标事件
        dom.mainCanvas.addEventListener('mousedown', onMouseDown);
        dom.mainCanvas.addEventListener('mousemove', onMouseMove);
        dom.mainCanvas.addEventListener('mouseup', onMouseUp);
        dom.mainCanvas.addEventListener('mouseleave', onMouseUp);
        dom.mainCanvas.addEventListener('contextmenu', e => e.preventDefault());
        dom.mainCanvas.addEventListener('wheel', onWheel, { passive: false });

        // 小地图
        dom.minimapCanvas.addEventListener('click', onMinimapClick);

        // 键盘
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('keyup', onKeyUp);

        // 窗口大小
        window.addEventListener('resize', () => {
            setupCanvas();
            render();
        });

        // 历史按钮状态
        updateHistoryButtons();
    }

    function setTerrain(terrain) {
        state.currentTerrain = terrain;
        dom.terrainPicker.querySelectorAll('.terrain-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.terrain === terrain);
        });
    }

    // ========== 鼠标绘制 ==========
    function onMouseDown(e) {
        const rect = dom.mainCanvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        if (state.spacePressed || e.button === 1) {
            state.isPanning = true;
            dom.canvasContainer.classList.add('panning');
            state.panStartX = mouseX - state.panX;
            state.panStartY = mouseY - state.panY;
            return;
        }

        if (e.button === 2) {
            state.isErasing = true;
            state.isDrawing = true;
            state.pendingChanges = [];
            paintAt(mouseX, mouseY, true);
            return;
        }

        if (e.button === 0) {
            state.isDrawing = true;
            state.isErasing = false;
            state.pendingChanges = [];
            paintAt(mouseX, mouseY, false);
        }
    }

    function onMouseMove(e) {
        const rect = dom.mainCanvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const tile = screenToTile(mouseX, mouseY);
        updateStatusBar(tile.x, tile.y);

        if (state.isPanning) {
            state.panX = mouseX - state.panStartX;
            state.panY = mouseY - state.panStartY;
            render();
            return;
        }

        if (state.isDrawing) {
            paintAt(mouseX, mouseY, state.isErasing);
        } else {
            render();
            drawHoverIndicator(tile.x, tile.y);
        }
    }

    function onMouseUp() {
        if (state.isPanning) {
            state.isPanning = false;
            dom.canvasContainer.classList.remove('panning');
        }

        if (state.isDrawing && state.pendingChanges && state.pendingChanges.length > 0) {
            saveState();
            state.pendingChanges = null;
        }

        state.isDrawing = false;
        state.isErasing = false;
        state.lastTile = { x: -1, y: -1 };
        render();
    }

    function onWheel(e) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? 0.9 : 1.1;
        const newZoom = Math.max(0.25, Math.min(3, state.zoom * delta));

        const rect = dom.mainCanvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const worldX = (mouseX - state.panX) / state.zoom;
        const worldY = (mouseY - state.panY) / state.zoom;

        state.zoom = newZoom;

        state.panX = mouseX - worldX * state.zoom;
        state.panY = mouseY - worldY * state.zoom;

        render();
    }

    function onKeyDown(e) {
        if (e.code === 'Space') {
            state.spacePressed = true;
            dom.canvasContainer.style.cursor = 'grab';
            e.preventDefault();
        }

        if (e.ctrlKey || e.metaKey) {
            if (e.code === 'KeyZ') {
                e.preventDefault();
                undo();
            } else if (e.code === 'KeyY') {
                e.preventDefault();
                redo();
            }
        }
    }

    function onKeyUp(e) {
        if (e.code === 'Space') {
            state.spacePressed = false;
            dom.canvasContainer.style.cursor = '';
        }
    }

    function paintAt(screenX, screenY, erase) {
        const tile = screenToTile(screenX, screenY);
        if (!tile || (tile.x === state.lastTile.x && tile.y === state.lastTile.y)) {
            return;
        }

        state.lastTile = { x: tile.x, y: tile.y };

        if (tile.x < 0 || tile.x >= state.mapWidth || tile.y < 0 || tile.y >= state.mapHeight) {
            return;
        }

        const layer = state.layers[state.currentLayerIndex];
        if (!layer || layer.locked) return;

        const terrainId = erase ? 0 : TERRAINS[state.currentTerrain].id;
        const oldValue = layer.data[tile.y][tile.x];

        if (oldValue !== terrainId) {
            layer.data[tile.y][tile.x] = terrainId;
            state.pendingChanges.push({
                layerIndex: state.currentLayerIndex,
                x: tile.x,
                y: tile.y,
                oldValue,
                newValue: terrainId
            });
            render();
        }
    }

    function screenToTile(screenX, screenY) {
        const worldX = (screenX - state.panX) / state.zoom;
        const worldY = (screenY - state.panY) / state.zoom;
        return {
            x: Math.floor(worldX / state.tileSize),
            y: Math.floor(worldY / state.tileSize)
        };
    }

    function tileToScreen(tileX, tileY) {
        return {
            x: tileX * state.tileSize * state.zoom + state.panX,
            y: tileY * state.tileSize * state.zoom + state.panY
        };
    }

    // ========== 绘制 ==========
    function render() {
        const ctx = dom.mainCtx;
        const canvas = dom.mainCanvas;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.save();
        ctx.translate(state.panX, state.panY);
        ctx.scale(state.zoom, state.zoom);

        for (let i = 0; i < state.layers.length; i++) {
            const layer = state.layers[i];
            if (!layer.visible) continue;
            drawLayer(ctx, layer, i === state.currentLayerIndex);
        }

        if (state.showGrid) {
            drawGrid(ctx);
        }

        drawMapBorder(ctx);

        ctx.restore();

        drawMinimap();
    }

    function drawLayer(ctx, layer, isActive) {
        if (!layer.visible) return;

        const alpha = isActive ? 1 : 0.7;
        ctx.globalAlpha = alpha;

        for (let y = 0; y < state.mapHeight; y++) {
            for (let x = 0; x < state.mapWidth; x++) {
                const terrainId = layer.data[y][x];
                if (terrainId === 0) continue;

                const terrain = TERRAIN_BY_ID[terrainId];
                if (!terrain) continue;

                const px = x * state.tileSize;
                const py = y * state.tileSize;

                drawTerrainTile(ctx, px, py, state.tileSize, terrain.key);
            }
        }

        ctx.globalAlpha = 1;
    }

    function drawTerrainTile(ctx, x, y, size, terrainKey) {
        ctx.save();
        ctx.fillStyle = TERRAINS[terrainKey].color;
        ctx.fillRect(x, y, size, size);

        const halfSize = size / 2;

        switch (terrainKey) {
            case 'grass':
                ctx.fillStyle = '#8bc34a';
                ctx.beginPath();
                ctx.arc(x + halfSize * 0.6, y + halfSize * 0.6, size * 0.08, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#689f38';
                ctx.beginPath();
                ctx.arc(x + halfSize * 1.4, y + halfSize * 1.4, size * 0.06, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = '#558b2f';
                ctx.beginPath();
                ctx.arc(x + halfSize * 0.4, y + halfSize * 1.2, size * 0.05, 0, Math.PI * 2);
                ctx.fill();
                break;

            case 'water':
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
                ctx.lineWidth = Math.max(1, size * 0.03);
                for (let i = 0; i < 3; i++) {
                    ctx.beginPath();
                    ctx.moveTo(x, y + (i + 1) * size / 4);
                    ctx.lineTo(x + size, y + (i + 1) * size / 4);
                    ctx.stroke();
                }
                break;

            case 'mountain':
                ctx.fillStyle = '#757575';
                ctx.beginPath();
                ctx.moveTo(x + size * 0.1, y + size * 0.9);
                ctx.lineTo(x + halfSize, y + size * 0.15);
                ctx.lineTo(x + size * 0.6, y + size * 0.7);
                ctx.lineTo(x + size * 0.9, y + size * 0.9);
                ctx.closePath();
                ctx.fill();

                ctx.fillStyle = '#bdbdbd';
                ctx.beginPath();
                ctx.moveTo(x + halfSize, y + size * 0.15);
                ctx.lineTo(x + halfSize * 1.3, y + size * 0.45);
                ctx.lineTo(x + halfSize * 0.75, y + size * 0.45);
                ctx.closePath();
                ctx.fill();
                break;

            case 'forest':
                ctx.fillStyle = '#5d4037';
                ctx.fillRect(x + halfSize - size * 0.06, y + halfSize, size * 0.12, size * 0.4);

                ctx.fillStyle = '#2e7d32';
                ctx.beginPath();
                ctx.moveTo(x + halfSize, y + size * 0.1);
                ctx.lineTo(x + size * 0.85, y + halfSize);
                ctx.lineTo(x + size * 0.15, y + halfSize);
                ctx.closePath();
                ctx.fill();

                ctx.fillStyle = '#1b5e20';
                ctx.beginPath();
                ctx.moveTo(x + halfSize, y + size * 0.25);
                ctx.lineTo(x + size * 0.75, y + size * 0.55);
                ctx.lineTo(x + size * 0.25, y + size * 0.55);
                ctx.closePath();
                ctx.fill();
                break;

            case 'road':
                ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
                ctx.lineWidth = Math.max(1, size * 0.03);
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + size, y + size);
                ctx.moveTo(x + size, y);
                ctx.lineTo(x, y + size);
                ctx.stroke();
                break;
        }

        ctx.restore();
    }

    function drawGrid(ctx) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.lineWidth = 1 / state.zoom;

        for (let x = 0; x <= state.mapWidth; x++) {
            const px = x * state.tileSize;
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, state.mapHeight * state.tileSize);
            ctx.stroke();
        }

        for (let y = 0; y <= state.mapHeight; y++) {
            const py = y * state.tileSize;
            ctx.beginPath();
            ctx.moveTo(0, py);
            ctx.lineTo(state.mapWidth * state.tileSize, py);
            ctx.stroke();
        }
    }

    function drawMapBorder(ctx) {
        ctx.strokeStyle = '#e94560';
        ctx.lineWidth = 2 / state.zoom;
        ctx.strokeRect(0, 0, state.mapWidth * state.tileSize, state.mapHeight * state.tileSize);
    }

    function drawHoverIndicator(tileX, tileY) {
        if (tileX < 0 || tileX >= state.mapWidth || tileY < 0 || tileY >= state.mapHeight) {
            return;
        }

        const ctx = dom.mainCtx;
        const pos = tileToScreen(tileX, tileY);
        const size = state.tileSize * state.zoom;

        ctx.save();
        ctx.strokeStyle = '#e94560';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(pos.x, pos.y, size, size);
        ctx.restore();
    }

    function drawMinimap() {
        const ctx = dom.minimapCtx;
        const canvas = dom.minimapCanvas;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const tileW = canvas.width / state.mapWidth;
        const tileH = canvas.height / state.mapHeight;

        for (let y = 0; y < state.mapHeight; y++) {
            for (let x = 0; x < state.mapWidth; x++) {
                let terrainId = 0;
                for (let i = state.layers.length - 1; i >= 0; i--) {
                    const layer = state.layers[i];
                    if (!layer.visible) continue;
                    const id = layer.data[y][x];
                    if (id !== 0) {
                        terrainId = id;
                        break;
                    }
                }

                if (terrainId === 0) {
                    ctx.fillStyle = '#1a1a2e';
                } else {
                    ctx.fillStyle = TERRAIN_BY_ID[terrainId].color;
                }

                ctx.fillRect(x * tileW, y * tileH, tileW, tileH);
            }
        }

        const viewportX = -state.panX / state.zoom;
        const viewportY = -state.panY / state.zoom;
        const viewportW = dom.mainCanvas.width / state.zoom;
        const viewportH = dom.mainCanvas.height / state.zoom;

        const scaleX = canvas.width / (state.mapWidth * state.tileSize);
        const scaleY = canvas.height / (state.mapHeight * state.tileSize);

        ctx.strokeStyle = '#e94560';
        ctx.lineWidth = 1;
        ctx.strokeRect(
            viewportX * scaleX,
            viewportY * scaleY,
            viewportW * scaleX,
            viewportH * scaleY
        );
    }

    function onMinimapClick(e) {
        const rect = dom.minimapCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        const scaleX = (state.mapWidth * state.tileSize) / dom.minimapCanvas.width;
        const scaleY = (state.mapHeight * state.tileSize) / dom.minimapCanvas.height;

        const worldX = x * scaleX;
        const worldY = y * scaleY;

        state.panX = -worldX * state.zoom + dom.mainCanvas.width / 2;
        state.panY = -worldY * state.zoom + dom.mainCanvas.height / 2;

        render();
    }

    // ========== 图层管理 ==========
    function renderLayerList() {
        dom.layerList.innerHTML = '';

        for (let i = state.layers.length - 1; i >= 0; i--) {
            const layer = state.layers[i];
            const div = document.createElement('div');
            div.className = `layer-item ${i === state.currentLayerIndex ? 'active' : ''} ${!layer.visible ? 'hidden' : ''}`;
            div.dataset.index = i;

            div.innerHTML = `
                <span class="layer-icon">${layer.type === 'ground' ? '🏞️' : '📦'}</span>
                <span class="layer-name">${layer.name}</span>
                <button class="layer-visibility-btn" title="显示/隐藏">
                    ${layer.visible ? '👁️' : '👁️‍🗨️'}
                </button>
                <button class="layer-delete-btn" title="删除图层" ${state.layers.length <= 1 ? 'disabled style="opacity:0.3;cursor:not-allowed"' : ''}>
                    🗑️
                </button>
            `;

            div.addEventListener('click', (e) => {
                if (!e.target.closest('button')) {
                    selectLayer(i);
                }
            });

            const visBtn = div.querySelector('.layer-visibility-btn');
            visBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleLayerVisibility(i);
            });

            const delBtn = div.querySelector('.layer-delete-btn');
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (state.layers.length > 1) {
                    deleteLayer(i);
                }
            });

            dom.layerList.appendChild(div);
        }
    }

    function selectLayer(index) {
        state.currentLayerIndex = index;
        renderLayerList();
        render();
        updateStatusBar();
    }

    function toggleLayerVisibility(index) {
        state.layers[index].visible = !state.layers[index].visible;
        renderLayerList();
        render();
    }

    function addLayer() {
        const name = prompt('输入图层名称:', `图层 ${state.layers.length + 1}`);
        if (name === null) return;

        const layer = createLayer(name || '新图层', 'objects');
        state.layers.push(layer);
        state.currentLayerIndex = state.layers.length - 1;
        saveState();
        renderLayerList();
        render();
        updateUI();
    }

    function deleteLayer(index) {
        if (state.layers.length <= 1) return;
        if (!confirm(`确定删除图层 "${state.layers[index].name}" 吗？`)) return;

        state.layers.splice(index, 1);
        if (state.currentLayerIndex >= state.layers.length) {
            state.currentLayerIndex = state.layers.length - 1;
        }
        saveState();
        renderLayerList();
        render();
        updateUI();
    }

    function clearCurrentLayer() {
        const layer = state.layers[state.currentLayerIndex];
        if (!layer) return;
        if (!confirm(`确定清空图层 "${layer.name}" 吗？`)) return;

        const oldData = layer.data.map(row => [...row]);
        for (let y = 0; y < state.mapHeight; y++) {
            layer.data[y].fill(0);
        }

        saveState({
            type: 'clear',
            layerIndex: state.currentLayerIndex,
            oldData
        });

        render();
    }

    // ========== 撤销重做 ==========
    function saveState(customSnapshot) {
        let snapshot;
        if (customSnapshot) {
            snapshot = customSnapshot;
        } else {
            const changes = state.pendingChanges ? state.pendingChanges.map(c => ({
                layerIndex: c.layerIndex,
                x: c.x,
                y: c.y,
                before: c.oldValue,
                after: c.newValue
            })) : [];
            snapshot = {
                type: 'paint',
                changes
            };
        }

        state.history = state.history.slice(0, state.historyIndex + 1);
        state.history.push(snapshot);

        if (state.history.length > state.maxHistory) {
            state.history.shift();
        } else {
            state.historyIndex++;
        }

        updateHistoryButtons();
    }

    function undo() {
        if (state.historyIndex <= 0) return;
        state.historyIndex--;

        const snapshot = state.history[state.historyIndex];
        restoreSnapshot(snapshot, 'undo');

        updateHistoryButtons();
        render();
        updateUI();
    }

    function redo() {
        if (state.historyIndex >= state.history.length - 1) return;
        state.historyIndex++;

        const snapshot = state.history[state.historyIndex];
        restoreSnapshot(snapshot, 'redo');

        updateHistoryButtons();
        render();
        updateUI();
    }

    function restoreSnapshot(snapshot, direction) {
        if (snapshot.type === 'paint' && snapshot.changes) {
            const valueKey = direction === 'undo' ? 'before' : 'after';
            snapshot.changes.forEach(change => {
                const layer = state.layers[change.layerIndex];
                if (layer && change.y >= 0 && change.y < state.mapHeight && change.x >= 0 && change.x < state.mapWidth) {
                    layer.data[change.y][change.x] = change[valueKey];
                }
            });
        } else if (snapshot.type === 'clear') {
            if (direction === 'undo' && snapshot.oldData) {
                const layer = state.layers[snapshot.layerIndex];
                layer.data = snapshot.oldData.map(row => [...row]);
            } else if (direction === 'redo') {
                const layer = state.layers[snapshot.layerIndex];
                for (let y = 0; y < state.mapHeight; y++) {
                    layer.data[y].fill(0);
                }
            }
        } else if (snapshot.type === 'resize') {
            if (direction === 'undo') {
                state.mapWidth = snapshot.oldWidth;
                state.mapHeight = snapshot.oldHeight;
                state.layers = snapshot.oldLayers.map(layer => ({
                    ...layer,
                    data: layer.data.map(row => [...row])
                }));
            } else {
                state.mapWidth = snapshot.newWidth;
                state.mapHeight = snapshot.newHeight;
                state.layers = snapshot.newLayers.map(layer => ({
                    ...layer,
                    data: layer.data.map(row => [...row])
                }));
            }
            state.tileSize = snapshot.tileSize;
            dom.mapWidthInput.value = state.mapWidth;
            dom.mapHeightInput.value = state.mapHeight;
            dom.tileSizeInput.value = state.tileSize;
            setupCanvas();
        }

        renderLayerList();
    }

    function updateHistoryButtons() {
        dom.undoBtn.disabled = state.historyIndex <= 0;
        dom.redoBtn.disabled = state.historyIndex >= state.history.length - 1;
    }

    // ========== 地图尺寸 ==========
    function applyMapSize() {
        const newWidth = parseInt(dom.mapWidthInput.value) || 20;
        const newHeight = parseInt(dom.mapHeightInput.value) || 15;
        const newTileSize = parseInt(dom.tileSizeInput.value) || 32;

        const clampedWidth = Math.max(10, Math.min(50, newWidth));
        const clampedHeight = Math.max(10, Math.min(50, newHeight));
        const clampedTileSize = Math.max(16, Math.min(64, newTileSize));

        if (clampedWidth === state.mapWidth && 
            clampedHeight === state.mapHeight && 
            clampedTileSize === state.tileSize) {
            return;
        }

        const oldWidth = state.mapWidth;
        const oldHeight = state.mapHeight;
        const oldLayers = state.layers.map(layer => ({
            ...layer,
            data: layer.data.map(row => [...row])
        }));

        resizeMap(clampedWidth, clampedHeight);
        state.tileSize = clampedTileSize;

        const newLayers = state.layers.map(layer => ({
            ...layer,
            data: layer.data.map(row => [...row])
        }));

        dom.mapWidthInput.value = state.mapWidth;
        dom.mapHeightInput.value = state.mapHeight;
        dom.tileSizeInput.value = state.tileSize;

        saveState({
            type: 'resize',
            oldWidth,
            oldHeight,
            oldLayers,
            newWidth: clampedWidth,
            newHeight: clampedHeight,
            newLayers,
            tileSize: clampedTileSize
        });

        setupCanvas();
        centerCanvas();
        render();
        updateUI();
    }

    function resizeMap(newWidth, newHeight) {
        state.layers.forEach(layer => {
            const newData = new Array(newHeight);
            const defaultTerrain = layer.type === 'ground' ? TERRAINS.grass.id : 0;
            for (let y = 0; y < newHeight; y++) {
                newData[y] = new Array(newWidth).fill(defaultTerrain);
                for (let x = 0; x < newWidth; x++) {
                    if (y < state.mapHeight && x < state.mapWidth) {
                        newData[y][x] = layer.data[y][x];
                    }
                }
            }
            layer.data = newData;
        });

        state.mapWidth = newWidth;
        state.mapHeight = newHeight;
    }

    // ========== 导入导出 ==========
    function exportMap() {
        const exportData = {
            version: 1,
            mapWidth: state.mapWidth,
            mapHeight: state.mapHeight,
            tileSize: state.tileSize,
            terrains: Object.keys(TERRAINS).filter(k => k !== 'empty').map(key => ({
                id: TERRAINS[key].id,
                key,
                name: TERRAINS[key].name
            })),
            layers: state.layers.map(layer => ({
                id: layer.id,
                name: layer.name,
                type: layer.type,
                visible: layer.visible,
                data: layer.data.map(row => [...row])
            }))
        };

        const json = JSON.stringify(exportData, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `map_${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function importMap(e) {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = function(event) {
            try {
                const data = JSON.parse(event.target.result);

                if (!data.mapWidth || !data.mapHeight || !data.layers) {
                    throw new Error('无效的地图文件格式');
                }

                state.mapWidth = Math.max(10, Math.min(50, data.mapWidth));
                state.mapHeight = Math.max(10, Math.min(50, data.mapHeight));
                state.tileSize = data.tileSize || 32;

                state.layers = data.layers.map(layer => ({
                    id: layer.id || Date.now() + Math.random(),
                    name: layer.name || '未命名',
                    type: layer.type || 'objects',
                    visible: layer.visible !== false,
                    locked: layer.locked || false,
                    data: layer.data.map(row => [...row])
                }));

                if (state.layers.length === 0) {
                    createInitialLayers();
                }

                state.currentLayerIndex = 0;
                state.history = [];
                state.historyIndex = -1;

                dom.mapWidthInput.value = state.mapWidth;
                dom.mapHeightInput.value = state.mapHeight;
                dom.tileSizeInput.value = state.tileSize;

                saveState();
                setupCanvas();
                centerCanvas();
                renderLayerList();
                render();
                updateUI();

                alert('地图导入成功！');
            } catch (err) {
                alert('导入失败: ' + err.message);
                console.error(err);
            }
        };
        reader.readAsText(file);
        e.target.value = '';
    }

    // ========== UI 更新 ==========
    function updateUI() {
        renderLayerList();
        updateHistoryButtons();
        updateStatusBar();
    }

    function updateStatusBar(tileX, tileY) {
        const layer = state.layers[state.currentLayerIndex];
        let tileInfo = '';
        if (tileX !== undefined && tileY !== undefined) {
            if (tileX >= 0 && tileX < state.mapWidth && tileY >= 0 && tileY < state.mapHeight) {
                const terrainId = layer ? layer.data[tileY][tileX] : 0;
                const terrain = TERRAIN_BY_ID[terrainId];
                tileInfo = ` | 格子: (${tileX}, ${tileY}) - ${terrain ? terrain.name : '空'}`;
            } else {
                tileInfo = ` | 格子: (${tileX}, ${tileY}) - 超出范围`;
            }
        } else {
            tileInfo = ' | 格子: (-)';
        }

        dom.statusInfo.textContent = 
            `地图: ${state.mapWidth} × ${state.mapHeight} | ` +
            `当前: ${layer ? layer.name : '-'} | ` +
            `缩放: ${Math.round(state.zoom * 100)}%` +
            tileInfo;
    }

    // 启动
    init();

})();
