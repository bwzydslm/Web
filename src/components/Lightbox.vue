<script setup>
/* ============================================================================
 *  Lightbox.vue —— 图片灯箱（PhotoSwipe 5 内核 + 米白/墨黑极简皮肤）
 *
 *  手势与交互：
 *    · 手机/触控：左右滑跟手切图、下滑跟手缩小关闭、双指中点捏合缩放、
 *                 双击定点放大/还原、放大后边界钳制拖拽、单击显隐工具栏
 *    · 桌面端：滚轮以指针为中心缩放、← / → 切图、Esc 关闭、点空白关闭
 *    · 护眼模式兼容：.pswp z-index 设为 9000（低于护眼遮罩 9999）
 * ==========================================================================*/

import { onBeforeUnmount, watch } from 'vue'
import PhotoSwipe from 'photoswipe'
import 'photoswipe/style.css'
import { Store } from '../lib/store'

const props = defineProps({
  open: { type: Boolean, default: false },
  /** 图片列表：[{ src, w?, h?, caption?, sub?, element? }] */
  items: { type: Array, default: () => [] },
  index: { type: Number, default: 0 },
  /** 兼容旧的单图用法 */
  src: { type: String, default: '' },
  caption: { type: String, default: '' },
})
const emit = defineEmits(['close'])

let pswp = null

function buildDataSource() {
  if (props.items && props.items.length) {
    return props.items.map((it) => {
      const el = it.element || null
      const nw = (el && el.naturalWidth) || 0
      const nh = (el && el.naturalHeight) || 0
      const w = Number(it.w) || nw || 1200
      const h = Number(it.h) || nh || 900
      return {
        src: it.src,
        msrc: it.msrc || it.src,
        w,
        h,
        alt: it.caption || '',
        caption: it.caption || '',
        sub: it.sub || '',
        element: el || undefined,
        _unknownSize: !(Number(it.w) || nw),
      }
    })
  }
  if (props.src) {
    return [{
      src: props.src,
      msrc: props.src,
      w: 1200,
      h: 900,
      alt: props.caption || '',
      caption: props.caption || '',
      sub: '',
      _unknownSize: true,
    }]
  }
  return []
}

function destroyInstance() {
  if (!pswp) return
  const inst = pswp
  pswp = null
  try { inst.close() } catch { /* ignore */ }
}

function openGallery() {
  if (!Store.get('wall.lightbox', true)) {
    emit('close')
    return
  }

  const dataSource = buildDataSource()
  if (!dataSource.length) {
    emit('close')
    return
  }

  destroyInstance()

  const startIndex = Math.max(0, Math.min(props.index || 0, dataSource.length - 1))

  pswp = new PhotoSwipe({
    dataSource,
    index: startIndex,
    bgOpacity: 0.96,
    showHideAnimationType: 'zoom',
    wheelToZoom: true,
    pinchToClose: true,
    closeOnVerticalDrag: true,
    tapAction: 'toggle-controls',
    doubleTapAction: 'zoom',
    bgClickAction: 'close',
    zoom: false,
    counter: true,
    arrowPrev: dataSource.length > 1,
    arrowNext: dataSource.length > 1,
    mainClass: 'amoyba-pswp',
    paddingFn: (viewportSize) => {
      const mobile = viewportSize.x <= 720
      return {
        top: mobile ? 56 : 64,
        bottom: mobile ? 68 : 74,
        left: mobile ? 8 : 56,
        right: mobile ? 8 : 56,
      }
    },
  })

  /* 底部极简图注栏 */
  pswp.on('uiRegister', () => {
    pswp.ui.registerElement({
      name: 'amoyba-caption',
      order: 9,
      isButton: false,
      appendTo: 'root',
      html: '',
      onInit: (el, instance) => {
        const update = () => {
          const data = instance.currSlide && instance.currSlide.data
          if (!data || (!data.caption && !data.sub)) {
            el.innerHTML = ''
            el.style.display = 'none'
            return
          }
          el.style.display = ''
          el.innerHTML = ''
          if (data.caption) {
            const titleEl = document.createElement('div')
            titleEl.className = 'amoyba-pswp__title'
            titleEl.textContent = data.caption
            el.appendChild(titleEl)
          }
          if (data.sub) {
            const subEl = document.createElement('div')
            subEl.className = 'amoyba-pswp__sub'
            subEl.textContent = data.sub
            el.appendChild(subEl)
          }
        }
        instance.on('change', update)
        update()
      },
    })
  })

  /* 对未知尺寸的图片，加载完毕后自动修正真实宽高比 */
  pswp.on('contentLoadImage', (e) => {
    const { content } = e
    if (!content.data._unknownSize) return
    const img = content.element
    if (!img) return
    const syncSize = () => {
      if (img.naturalWidth && img.naturalHeight) {
        content.data.w = img.naturalWidth
        content.data.h = img.naturalHeight
        content.data._unknownSize = false
        if (pswp) pswp.refreshSlideContent(content.index)
      }
    }
    if (img.complete) syncSize()
    else img.addEventListener('load', syncSize, { once: true })
  })

  pswp.on('destroy', () => {
    pswp = null
    if (props.open) emit('close')
  })

  pswp.init()
}

watch(
  () => props.open,
  (v) => {
    if (v) openGallery()
    else destroyInstance()
  },
)

onBeforeUnmount(destroyInstance)
</script>

<template>
  <!-- PhotoSwipe 5 自行挂载到 document.body，这里不占 DOM -->
  <span style="display:none" aria-hidden="true" />
</template>

<style>
/* ============================================================================
 *  PhotoSwipe 5 · 米白/墨黑极简编辑感皮肤
 *  ⚠ z-index 保持 9000（低于护眼模式 body::after 的 9999），护眼滤镜全覆盖
 * ==========================================================================*/
.pswp.amoyba-pswp {
  z-index: 9000;
  --pswp-bg: var(--bg, #f6f4ef);
  --pswp-icon-color: var(--text, #1c1b18);
  --pswp-icon-color-secondary: var(--bg, #f6f4ef);
  --pswp-icon-stroke-color: var(--text, #1c1b18);
  --pswp-icon-stroke-width: 1.5px;
}

.amoyba-pswp .pswp__bg {
  background: var(--bg, #f6f4ef);
}

.amoyba-pswp .pswp__top-bar {
  padding: 12px 16px 0;
  height: auto;
  align-items: center;
}

.amoyba-pswp .pswp__counter {
  font-family: var(--mono);
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: var(--text-2, #4a4842);
  text-shadow: none;
  opacity: 0.9;
  margin-left: 4px;
  height: 36px;
  line-height: 36px;
}

/* 顶部关闭键 & 左右翻页键：统一胶囊细线框 */
.amoyba-pswp .pswp__button--close,
.amoyba-pswp .pswp__button--arrow {
  width: 38px;
  height: 38px;
  border-radius: 999px;
  border: 1px solid var(--line, #dedad0);
  background: var(--card, #fcfbf8);
  opacity: 0.92;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.16s var(--ease), background-color 0.16s var(--ease), opacity 0.16s var(--ease);
}

.amoyba-pswp .pswp__button--close:hover,
.amoyba-pswp .pswp__button--arrow:hover {
  opacity: 1;
  border-color: var(--accent, #22211e);
  background: var(--card-2, #efece4);
}

.amoyba-pswp .pswp__button--arrow {
  top: 50%;
  margin-top: -19px;
}
.amoyba-pswp .pswp__button--arrow--prev {
  left: 14px;
}
.amoyba-pswp .pswp__button--arrow--next {
  right: 14px;
}
.amoyba-pswp .pswp__button--arrow .pswp__icn {
  position: static;
  margin: 0;
  width: 22px;
  height: 22px;
}
.amoyba-pswp .pswp__button--close .pswp__icn {
  position: static;
  margin: 0;
  width: 18px;
  height: 18px;
}
.amoyba-pswp .pswp__icn-shadow {
  display: none;
}

/* 底部极简图注 */
.amoyba-pswp .pswp__amoyba-caption {
  position: absolute;
  left: 50%;
  bottom: max(16px, env(safe-area-inset-bottom));
  transform: translateX(-50%);
  max-width: min(560px, calc(100vw - 32px));
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid var(--line, #dedad0);
  background: var(--card, #fcfbf8);
  text-align: center;
  pointer-events: none;
  transition: opacity 0.2s var(--ease);
}

.amoyba-pswp.pswp--ui-visible .pswp__amoyba-caption {
  opacity: 0.96;
}
.amoyba-pswp:not(.pswp--ui-visible) .pswp__amoyba-caption {
  opacity: 0;
}

.amoyba-pswp__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text, #1c1b18);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.amoyba-pswp__sub {
  margin-top: 2px;
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--muted, #78746b);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 手机端隐藏左右箭头，直接左右滑切图更干净 */
@media (max-width: 720px) {
  .amoyba-pswp .pswp__button--arrow {
    display: none;
  }
}
</style>
