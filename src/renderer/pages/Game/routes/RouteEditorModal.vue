<template>
  <Teleport to="body">
    <div class="overlay" :class="{ maximized }">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="route-editor-title">
        <header>
          <h3 id="route-editor-title">{{ preview ? '对比在线线路' : '编辑线路' }}</h3>
          <button :title="maximized ? '还原' : '最大化'" @click="maximized = !maximized">
            <Minimize2 v-if="maximized" :size="16" /><Maximize2 v-else :size="16" />
          </button>
          <button aria-label="关闭" :disabled="saving" @click="preview ? preview = null : emit('close')"><X :size="17" /></button>
        </header>
        <RouteComparison v-if="preview" :title="title" :routes="draftRoutes" :tree="draftTree" :online="preview"
          :running="running" :has-local="!!routes.length" @cancel="preview = null" @apply="applyPreview" />
        <div v-show="!preview" class="workspace" :inert="saving || fetching">
          <div class="toolbar" @pointerdown="edgeMenu = undefined">
            <template v-if="picking">
              <strong>选择前置线路</strong>
              <span class="summary">{{ selected?.name || '未命名线路' }} · 已选 {{ selected?.lockCondition?.preRouteIds.length ?? 0 }} 条</span>
            </template>
            <template v-else>
              <div class="tool-group" role="group" aria-label="编辑历史">
                <button title="撤销" :disabled="!history.canUndo.value" @click="restore(-1)"><Undo2 :size="16" /></button>
                <button title="重做" :disabled="!history.canRedo.value" @click="restore(1)"><Redo2 :size="16" /></button>
              </div>
              <div class="tool-group" role="group" aria-label="布局">
                <button title="自动整理" :disabled="!routeNodes.length" @click="autoArrange"><Network :size="15" /><span>自动整理</span></button>
              </div>
              <div class="tool-group community-tools" role="group" aria-label="在线线路">
                <button class="fetch-online" :disabled="fetching" @click="fetchOnline">
                  <CloudDownload :size="16" />{{ fetching ? '获取中…' : '获取在线线路' }}
                </button>
                <button class="contribute" :disabled="!community.account || !draftRoutes.length" @click="openContribution"
                  :title="!community.account ? '请先在设置 → VexusDB 登录' : !draftRoutes.length ? '请先创建线路' : '以 ' + community.account.name + ' 的身份投稿'">
                  <CloudUpload :size="16" />贡献线路<Lock v-if="!community.account" :size="12" />
                </button>
              </div>
            </template>
            <div class="tool-group zoom" role="group" aria-label="缩放">
              <button title="缩小" @click="zoomOut">−</button>
              <button title="重置缩放" @click="resetZoom">{{ Math.round(scale * 100) }}%</button>
              <button title="放大" @click="zoomIn">+</button>
            </div>
          </div>

          <div class="body">
            <div class="canvas-column">
              <div class="tree-scroll" @click="clearSelection" @dblclick="createRootAt" @scroll="edgeMenu = undefined">
                <div v-if="!routeNodes.length" class="canvas-empty">
                  <Network :size="30" />
                  <strong>双击空白处创建线路</strong>
                </div>
                <div class="tree-zoom" :style="{ width: canvasLayout.width * scale + 'px', height: canvasLayout.height * scale + 'px' }">
                  <div class="tree-canvas" ref="canvasElement" :style="{ transform: 'scale(' + scale + ')', '--node-padding': canvasLayout.padding + 'px' }">
                    <svg class="edge-layer" :width="canvasLayout.width" :height="canvasLayout.height">
                      <defs>
                        <marker :id="dependencyMarker" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto">
                          <polygon points="0,0 10,5 0,10" fill="var(--theme-focus)" />
                        </marker>
                      </defs>
                      <path class="wire" :d="wirePath" :opacity="dependencies.length ? .35 : 1" />
                      <g v-if="!picking">
                        <path v-for="edge in canvasLayout.edges" :key="edge.to.id" class="edge-hit"
                          :d="routeTreeEdgePath(edge)" @click.stop="showEdge(edge, $event)" @dblclick.stop>
                          <title>点击插入线路、分叉点或断开连接</title>
                        </path>
                      </g>
                      <path v-for="wire in dependencies" :key="`halo-${wire.id}`" class="dependency-halo" :d="wire.path" />
                      <path v-for="wire in dependencies" :key="`dep-${wire.id}`" class="dependency" :d="wire.path"
                        :marker-end="wire.arrow ? `url(#${dependencyMarker})` : undefined" />
                    </svg>
                    <div v-for="node in canvasLayout.nodes" :key="node.id"
                      :data-point="node.id"
                      :class="[node.isFork ? 'editor-fork' : 'editor-node', {
                        selected: selectedNode?.id === node.id, dragging: dragState?.pointId === node.id,
                        'drop-parent': dragParentTargetId === node.id,
                        prerequisite: picking && node.route && selected?.lockCondition?.preRouteIds.includes(node.route.id),
                        blocked: picking && node.id !== selectedNode?.id && (!node.route || blocked.has(node.route.id))
                      }]"
                      :style="{ left: node.x + 'px', top: node.y + 'px', width: node.width + 'px', height: node.height + 'px', '--route-color': nodeColor(node) }"
                      @pointerdown="startNodeDrag(node, $event)" @click.stop @dblclick.stop="rename(node)">
                      <span v-if="node.isFork" class="fork-diamond"></span>
                      <template v-else-if="node.route">
                        <input v-if="editing === node.route.id" v-model="node.route.name" maxlength="80" class="inline-name"
                          aria-label="重命名线路" @pointerdown.stop @dblclick.stop @blur="editing = ''" />
                        <div v-else class="editor-node-copy">
                          <strong><span v-for="(line, index) in node.nameLines" :key="index">{{ line }}</span></strong>
                          <small>{{ routeTypeLabel(node.route.type) }}</small>
                        </div>
                      </template>
                      <template v-if="selectedNode?.id === node.id">
                        <button v-if="picking" class="node-action finish-picking primary" title="完成" aria-label="完成前置线路选择"
                          @pointerdown.stop @dblclick.stop @click.stop="setPicking(false)">
                          <Check :size="14" :stroke-width="2.5" />
                        </button>
                        <button v-else class="node-action child" title="添加子线路" @pointerdown.stop @dblclick.stop @click.stop="addRoute(node)">
                          <Plus :size="14" />
                        </button>
                      </template>
                    </div>
                  </div>
                </div>
              </div>
              <div v-if="notice" class="canvas-notice" :class="notice.kind">
                <span :role="notice.kind === 'fetch-error' ? 'alert' : 'status'" :title="notice.text">{{ notice.text }}</span>
                <button v-if="notice.kind === 'delete-notice'" :disabled="!history.canUndo.value" @click="restore(-1)"><Undo2 :size="14" />撤销</button>
                <button aria-label="关闭提示" @click="dismissNotice"><X :size="15" /></button>
              </div>
              <div v-if="edgeMenu" class="edge-menu" :style="edgeMenu.style">
                <button @click="addRoute(edgeMenu.edge.from, undefined, edgeMenu.edge)">插入线路</button>
                <button @click="insertFork(edgeMenu.edge)">插入分叉点</button>
                <button @click="disconnect(edgeMenu.edge)">断开连接</button>
              </div>
            </div>
            <aside v-if="!picking && (selected || selectedNode)" :key="selectedId || forkId">
              <header>
                <h4><span v-if="selected" class="route-mark" :style="{ background: selected.color }"></span>{{ selected ? '线路属性' : '分叉点' }}</h4>
                <button title="收起属性" @click="clearSelection"><X :size="16" /></button>
              </header>
              <template v-if="selected">
                <div class="fields">
                  <label>名称<input ref="nameInput" v-model="selected.name" class="name-input" aria-label="线路名称" maxlength="80" placeholder="输入线路名称" @input="errorMessage = ''" /></label>
                  <label>类型
                    <select v-model="selected.type" aria-label="线路类型" @change="handleTypeChange(selected)">
                      <option v-for="option in ROUTE_TYPE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                  </label>
                  <div class="color-row">
                    颜色
                    <div class="colors" role="group" aria-label="线路颜色">
                      <button v-for="color in palette" :key="color" :title="color" :aria-pressed="selected.color.toLowerCase() === color"
                        :style="{ background: color }" @click="selected.color = color"></button>
                      <label class="custom-color" title="自定义线路颜色"
                        :style="isCustomColor ? { outline: '2px solid ' + selected.color, outlineOffset: '1px' } : undefined">
                        <Plus :size="12" />
                        <input v-model="selected.color" type="color" aria-label="自定义线路颜色" />
                      </label>
                    </div>
                  </div>
                  <label class="description">描述<textarea v-model="selected.description" aria-label="线路描述" rows="2" placeholder="添加描述（可选）"></textarea></label>
                  <section v-if="selected.type !== 'common'">
                    <header><h4><Lock :size="14" />剧情锁</h4>
                      <button v-if="canResetLock(selected)" @click="resetLock(selected)">重新上锁</button>
                      <button v-if="selected.lockCondition" @click="selected.lockCondition = null">清除</button>
                    </header>
                    <div v-if="prerequisiteTags.length" class="lock-row">
                      解锁条件
                      <div class="lock-mode" role="radiogroup" aria-label="解锁条件">
                        <label v-for="mode in lockOptions" :key="mode.value">
                          <input type="radio" name="lock-mode" :value="mode.value"
                            :checked="(selected.lockCondition?.mode ?? lockModes[selected.id] ?? 'all') === mode.value"
                            @change="setLockMode(selected, mode.value)" />
                          <span>{{ mode.label }}</span>
                        </label>
                      </div>
                    </div>
                    <div class="lock-row">
                      前置线路
                      <button class="pick" :title="hasCandidates ? '从画布选择前置线路' : '暂无可选前置线路'" :disabled="!hasCandidates" @click="setPicking(true)">
                        <Plus :size="13" />添加
                      </button>
                    </div>
                    <ul v-if="prerequisiteTags.length" class="prerequisite-tags" aria-label="已选前置线路">
                      <li v-for="tag in prerequisiteTags" :key="tag.id">
                        <span>{{ tag.name }}</span>
                        <button type="button" :aria-label="`移除前置线路：${tag.name}`" title="移除前置线路"
                          @click="togglePrerequisite(selected, tag.id)">
                          <X :size="12" aria-hidden="true" />
                        </button>
                      </li>
                    </ul>
                  </section>
                </div>
                <div class="actions">
                  <button class="danger" @click="removeRoute(selected)"><Trash2 :size="14" />删除线路</button>
                </div>
              </template>
              <template v-else-if="selectedNode">
                <button @click="addRoute(selectedNode)">添加子线路</button>
                <button @click="removeFork(selectedNode)">移除分叉点</button>
              </template>
            </aside>
          </div>
        </div>
        <RouteContributionDialog v-if="contributing" :title="title" :game-id="gameId" :routes="draftRoutes.map(copyRoute)"
          :tree="draftTree" @close="contributing = false" @submitted="submitted" />
        <p v-if="!preview && errorMessage" role="alert" class="error-message">{{ errorMessage }}</p>
        <footer v-if="!preview">
          <span v-if="applied" class="save-impact">已载入在线版本 v{{ applied.revision }}。{{ running ? '退出游戏后可保存。' : routes.length ? '保存后重置线路进度并解除旧关联，游玩记录保留。' : '保存后生效。' }}</span>
          <span v-else-if="removedCount" class="save-impact">保存后将删除 {{ removedCount }} 条线路，关联的游玩记录会保留。</span>
          <span v-else>双击节点重命名 · 拖动节点调整分支 · 点击连线插入分叉点</span>
          <button :disabled="saving" @click="emit('close')">取消</button>
          <button class="primary save-btn" :disabled="saving || fetching || (!!applied && running)" @click="saveRoutes">{{ saving ? '保存中…' : '保存' }}</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { Check, CloudDownload, CloudUpload, Lock, Maximize2, Minimize2, Network, Plus, Redo2, Undo2, Trash2, X } from '@lucide/vue'
import RouteComparison from './RouteComparison.vue'
import RouteContributionDialog from './RouteContributionDialog.vue'
import { getRouteColor, ROUTE_COLOR_PALETTE } from '@/shared/routeColors'
import { ROUTE_TYPE_OPTIONS, type Route, type RouteTree, type RouteType } from '@/shared/types'
import { routeTreeEdgePath, type RouteLayoutNode } from './routeTree'
import { copyRoute } from './useRouteDraft'
import { useRouteEditor } from './useRouteEditor'

const props = defineProps<{ gameId: string; title: string; routes: Route[]; tree: RouteTree }>()
const emit = defineEmits<{ close: [] }>()
const {
  draft, canvas, history, restore, removeRoute, saveRoutes, notice, dismissNotice,
  community, running, preview, fetching, contributing, fetchOnline, applyPreview, openContribution, submitted
} = useRouteEditor(props, () => emit('close'))
const {
  draftRoutes, draftTree, removedCount, selectedId, selected, applied, saving, errorMessage,
  prerequisiteTags, hasCandidates, blocked, canResetLock, resetLock, lockOptions, lockModes,
  setLockMode, togglePrerequisite, handleTypeChange
} = draft
const {
  forkId, editing, picking, selectedNode, dependencies, edgeMenu,
  canvasLayout, routeNodes, wirePath, scale, zoomIn, zoomOut, resetZoom,
  dragState, dragParentTargetId, startNodeDrag,
  autoArrange, clearSelection, setPicking, rename, addRoute, createRootAt, removeFork,
  showEdge, insertFork, disconnect
} = canvas

const maximized = ref(false)
const dependencyMarker = `route-dependency-${useId()}`
const palette = ROUTE_COLOR_PALETTE.slice(0, 7)
const isCustomColor = computed(() => !palette.some(color => color === selected.value?.color.toLowerCase()))
const nodeColor = (node: RouteLayoutNode) => node.route ? getRouteColor(node.route) : undefined
const routeTypeLabel = (type?: RouteType) =>
  ROUTE_TYPE_OPTIONS.find(option => option.value === type)?.label ?? ''
</script>

<style scoped src="./routeNode.css"></style>
<style scoped>
.overlay { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; background: var(--theme-scrim); }
.modal {
  /* 只缩短画布约 10%，补回标题、工具栏和页脚占用的固定高度。 */
  display: flex; flex-direction: column; box-sizing: border-box; width: 94vw; height: calc(83.7vh + 17px);
  border-radius: 16px; padding: 18px 22px; color: var(--theme-text); font-size: 13px;
  background: var(--theme-surface); box-shadow: 0 24px 70px var(--theme-shadow-strong);
}
.maximized .modal { width: 100vw; height: 100vh; border-radius: 0; }
header, footer, .toolbar, .zoom, .actions, .colors, h4 { display: flex; align-items: center; gap: 8px; }
h3, h4 { margin: 0; }
h3 { font-size: 18px; margin-right: auto; }
h4 { font-size: 14px; margin-right: auto; }
.summary, footer span { flex: 1; color: var(--theme-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 7px 10px;
  border-radius: 7px; background: transparent; color: var(--theme-text-secondary); border: 0;
  font: inherit; cursor: pointer; white-space: nowrap;
}
.modal > header > button { flex: none; width: 32px; height: 32px; padding: 0; }
button:hover:not(:disabled), button.active { background: var(--theme-accent-soft); color: var(--theme-focus); }
button:disabled { opacity: .42; cursor: default; }
button.primary { background: var(--theme-action); color: var(--theme-on-action); }
button.primary:hover:not(:disabled) { background: var(--theme-action); color: var(--theme-on-action); filter: brightness(1.1); }
.error-message { color: var(--theme-danger); }
.error-message { margin: 6px 0; max-height: 10vh; overflow: auto; overflow-wrap: anywhere; }
.workspace, .canvas-column { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.toolbar { margin: 12px 0; flex-wrap: wrap; gap: 4px; }
.tool-group { display: flex; align-items: center; gap: 2px; }
.tool-group + .tool-group::before {
  content: ''; width: 1px; height: 16px; margin: 0 6px; background: var(--theme-border);
}
.toolbar button { height: 30px; padding: 0 9px; }
.zoom { margin-left: auto; gap: 0; font-variant-numeric: tabular-nums; }
.zoom button:first-child, .zoom button:last-child { width: 30px; font-size: 16px; }
.zoom button:nth-child(2) { min-width: 54px; font-size: 12px; }
.body { flex: 1; display: flex; min-height: 0; border: 1px solid var(--theme-border); border-radius: 12px; overflow: hidden; position: relative; }
.canvas-column { position: relative; }
.canvas-notice {
  position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); z-index: 3;
  display: flex; align-items: center; gap: 4px; width: max-content; max-width: calc(100% - 24px); box-sizing: border-box;
  padding: 5px 6px 5px 14px; border: 1px solid var(--theme-border); border-radius: 10px;
  background: var(--theme-surface); box-shadow: 0 4px 16px var(--theme-shadow-strong);
}
.delete-notice span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.receipt span, .fetch-error span { overflow-wrap: anywhere; line-height: 1.5; }
.canvas-notice button { flex: none; color: var(--theme-focus); }
.tree-scroll { flex: 1; min-height: 0; position: relative; overflow: auto;
  background-color: var(--theme-field);
  background-image: radial-gradient(color-mix(in srgb, var(--theme-border) 55%, transparent) 1px, transparent 1px);
  background-size: 20px 20px; background-attachment: local; }
.canvas-empty { pointer-events: none; position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; color: var(--theme-text-muted); }
.canvas-empty strong { font-size: 15px; color: var(--theme-text-secondary); }
.tree-zoom { position: relative; overflow: clip; }
.tree-canvas { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.edge-layer { position: absolute; inset: 0; overflow: visible; pointer-events: none; fill: none; }
.edge-hit { stroke: transparent; stroke-width: 16; pointer-events: stroke; cursor: pointer; }
.edge-hit:hover { stroke: var(--theme-focus); stroke-opacity: .25; }
.dependency-halo { stroke: var(--theme-surface); stroke-width: 5; }
.dependency { stroke: var(--theme-focus); stroke-width: 2; stroke-dasharray: 5 5; stroke-linecap: round; }
.edge-menu { position: absolute; display: grid; padding: 6px; background: var(--theme-surface); border-radius: 10px; box-shadow: 0 4px 22px var(--theme-shadow-strong); z-index: 4; }
.editor-node {
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.editor-node:active { cursor: grabbing; }
.editor-node.dragging, .editor-fork.dragging { opacity: 0.72; outline: 2px solid var(--theme-focus); outline-offset: 2px; }
.editor-node.drop-parent, .editor-fork.drop-parent { border-color: var(--theme-success); box-shadow: 0 0 0 2px var(--theme-success-soft); }
.editor-node-copy { min-width: 0; display: flex; flex-direction: column; pointer-events: none; }
.editor-node-copy strong { font-weight: 500; color: var(--theme-text); font-size: 13px; line-height: 17px; }
.editor-node-copy strong span { display: block; white-space: pre; }
.editor-node-copy small { margin-top: 2px; color: var(--theme-text-muted); font-size: 11px; }
.editor-fork {
  position: absolute;
  width: 28px;
  height: 28px;

  display: grid;
  place-items: center;
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.editor-fork:active { cursor: grabbing; }
.editor-fork:hover .fork-diamond { border-color: var(--theme-focus); background: var(--theme-accent-soft); }
.editor-fork.drop-parent .fork-diamond { border-color: var(--theme-success); background: var(--theme-success-soft); }

.editor-node { justify-content: space-between; }
.editor-node svg { flex-shrink: 0; }
.selected, .prerequisite { outline: 2px solid var(--theme-focus); outline-offset: 1px; }
.prerequisite { background: var(--theme-accent-soft); }
.blocked { opacity: .55; cursor: not-allowed; }
.inline-name { width: 100%; min-width: 0; }
.node-action {
  position: absolute; top: 50%; left: calc(100% + 3px); transform: translateY(-50%);
  padding: 0; border-radius: 50%; z-index: 1;
}
.finish-picking { width: 22px; height: 22px; }
.child {
  width: 19px; height: 19px;
  background: var(--theme-accent-soft); border: 1px solid var(--theme-border); color: var(--theme-focus);
}
.child:hover:not(:disabled) { border-color: var(--theme-focus); }
aside {
  display: flex; flex-direction: column; gap: 8px; flex: 0 0 288px; min-height: 0;
  container-type: size; box-sizing: border-box; border-left: 1px solid var(--theme-border);
  padding: 12px 16px; background: var(--theme-surface);
}
aside > header { padding-left: 4px; }
aside > header button { padding: 6px; }
aside > header h4 { font-size: 13px; font-weight: 600; }
.route-mark { width: 9px; height: 9px; border-radius: 50%; }
.fields {
  flex: 1; min-height: 0; overflow-y: auto; padding: 3px 4px;
  scrollbar-width: thin; scrollbar-color: var(--theme-border-strong) transparent;
}
.fields > :not(:last-child) { margin-bottom: 12px; }
.fields > label, .color-row {
  display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 6px;
  align-items: center; color: var(--theme-text-muted);
}
.fields .description { align-items: baseline; }
.name-input, select, textarea, .inline-name {
  width: 100%; min-width: 0; padding: 7px 9px; box-sizing: border-box; font: inherit; border: 1px solid var(--theme-border);
  border-radius: 7px; background: var(--theme-field); color: var(--theme-text);
}
.fields :is(.name-input, select, textarea) { border-color: transparent; }
.fields :is(.name-input, textarea) { background: color-mix(in srgb, var(--theme-surface-muted) 60%, var(--theme-surface)); }
.fields select { background: transparent; }
.fields select:hover { background: var(--theme-surface-muted); }
.fields :is(.name-input, select, textarea):focus {
  outline: none; border-color: var(--theme-focus); box-shadow: 0 0 0 2px var(--theme-focus-ring);
}
textarea { resize: vertical; line-height: 1.4; }
.colors { gap: 4px; justify-content: space-between; padding: 4px 3px; }
.colors button, .custom-color {
  width: 16px; height: 16px; box-sizing: border-box; padding: 0; border-radius: 50%; cursor: pointer;
}
.colors button:not(:hover, [aria-pressed="true"]) { filter: saturate(.8); }
.colors button[aria-pressed="true"] { outline: 1.5px solid var(--theme-focus); outline-offset: 2px; }
.custom-color {
  position: relative; display: grid; place-items: center;
  color: var(--theme-text-secondary); border: 1px dashed var(--theme-border-strong); overflow: hidden;
}
.custom-color:focus-within { outline: 2px solid var(--theme-focus); }
.custom-color input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; border-top: 1px solid var(--theme-divider); padding-top: 10px; }
section h4 { font-size: 13px; gap: 6px; }
/* 动态出现的清除和重新上锁按钮不应撑高标题行。 */
section header { gap: 3px; min-height: 20px; }
section header button { font-size: 12px; height: 20px; padding: 0 5px; }
.lock-row { display: flex; align-items: center; justify-content: space-between; color: var(--theme-text-muted); }
.lock-mode {
  display: flex; padding: 3px; border-radius: 8px; background: var(--theme-surface-muted);
  width: 64%; font-size: 12px;
}
.lock-mode label { position: relative; flex: 1; cursor: pointer; }
.lock-mode input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; margin: 0; }
.lock-mode span { display: block; text-align: center; line-height: 24px; border-radius: 6px; }
.lock-mode label:hover span { color: var(--theme-text); }
.lock-mode input:checked + span {
  background: var(--theme-surface); color: var(--theme-accent); font-weight: 600;
  box-shadow: 0 1px 3px var(--theme-shadow-strong);
}
.lock-mode input:focus-visible + span { outline: 2px solid var(--theme-focus); }
.pick { color: var(--theme-accent); font-size: 12px; gap: 3px; padding: 3px 5px; }
.prerequisite-tags {
  display: flex; flex-wrap: wrap; gap: 5px; margin: 0; padding: 0; list-style: none;
}
.prerequisite-tags li {
  display: flex; align-items: center; gap: 3px; max-width: 100%; box-sizing: border-box;
  padding: 2px 3px 2px 8px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted) 75%, var(--theme-surface));
  color: var(--theme-text-secondary); font-size: 12px; line-height: 17px;
}
.prerequisite-tags span { min-width: 0; overflow-wrap: anywhere; text-wrap: balance; }
.prerequisite-tags button {
  flex: none; width: 19px; height: 19px; padding: 0; border-radius: 4px; color: var(--theme-text-muted);
}
.prerequisite-tags button:hover:not(:disabled) { background: var(--theme-danger-soft); color: var(--theme-danger); }
.actions { flex: none; padding-top: 6px; margin: 0 4px; border-top: 1px solid var(--theme-divider); }
.actions button { margin-left: -6px; padding: 5px 6px; color: color-mix(in srgb, var(--theme-danger) 75%, var(--theme-text-muted)); }
.actions button:is(:hover, :focus-visible):not(:disabled) { background: var(--theme-danger-soft); color: var(--theme-danger); }
/* 为两行前置标签预留空间，更多标签仍可随属性面板滚动。 */
@container (max-height: 450px) {
  .fields > :not(:last-child) { margin-bottom: 7px; }
  section { padding-top: 8px; gap: 6px; }
}
@container (max-height: 430px) {
  .fields > :not(:last-child) { margin-bottom: 6px; }
  .fields :is(.name-input, select, textarea) { padding-block: 5px; }
  .description textarea { height: 42px; }
  section { padding-top: 6px; gap: 5px; }
}
@container (max-height: 395px) {
  .fields > :not(:last-child) { margin-bottom: 4px; }
  .fields :is(.name-input, select, textarea), .actions button { padding-block: 4px; }
  .lock-mode span { line-height: 20px; }
  .actions { padding-top: 3px; }
  .description textarea { height: 38px; }
  section { padding-top: 5px; gap: 5px; }
}
@media (min-width: 851px) and (max-height: 660px) {
  .modal { min-height: min(540px, 98vh); padding-block: 12px; }
  .toolbar { margin-block: 7px; }
}
@media (max-height: 560px) {
  aside { gap: 4px; padding-block: 5px; }
  aside > header button { padding: 4px; }
}
footer { padding-top: 12px; }
footer .save-impact { visibility: visible; white-space: normal; }
footer button { min-width: 78px; }
@media (max-width: 850px) {
  .modal { width: 98vw; height: calc(87.3vh + 14px); padding: 10px; }
  aside { padding: 8px 12px; flex-basis: 258px; }
  .toolbar { margin: 6px 0; }
  .toolbar button { padding: 0 6px; }
  .tool-group + .tool-group::before { margin: 0 3px; }
  footer span { visibility: hidden; }
}
@media (max-width: 580px) {
  .toolbar button[title="自动整理"] span { display: none; }
  .body { flex-direction: column; }
  aside { flex: 0 0 45%; border-left: none; border-top: 1px solid var(--theme-border); }
}
</style>
