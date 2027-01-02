<script setup>
/* 页脚。结构与原 renderFooter() 一致。 */
import config from '../config'
import AppIcon from './AppIcon.vue'

const f = config.footer
</script>

<template>
  <footer class="footer" id="footer">
    <div class="footer__left">
      <span>{{ f.text || '' }}</span>
      <span v-if="f.note" class="footer__note">· {{ f.note }}</span>
      <!-- 字体署名：MiSans 许可协议要求在软件中注明，别顺手删掉 -->
      <span v-if="f.credit" class="footer__note footer__credit">· {{ f.credit }}</span>
    </div>
    <div class="footer__right">
      <a
        v-for="s in f.social || []"
        :key="s.label"
        class="icon-btn icon-btn--sm"
        :href="s.href"
        target="_blank"
        rel="noopener"
        :title="s.label"
      >
        <AppIcon :name="s.icon" :size="16" />
      </a>
      <a
        class="icon-btn icon-btn--sm"
        href="/rss.xml"
        target="_blank"
        rel="noopener"
        title="RSS 订阅碎碎念"
      >
        <AppIcon name="rss" :size="15" />
      </a>
    </div>
  </footer>
</template>
