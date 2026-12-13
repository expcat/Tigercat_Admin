<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button } from '@expcat/tigercat-vue/Button'
import { Card } from '@expcat/tigercat-vue/Card'
import { Result } from '@expcat/tigercat-vue/Result'
import { Countdown } from '@expcat/tigercat-vue/Countdown'
import AppLogo from '../components/AppLogo.vue'

const router = useRouter()
const route = useRoute()
const countdownTarget = Date.now() + 5000
const autoJumpEnabled = ref(true)

function goToLogin() {
  autoJumpEnabled.value = false
  router.replace({ name: 'login', query: route.query })
}
</script>

<template>
  <div
    class="flex flex-col md:flex-row w-full min-h-[500px] rounded-2xl overflow-hidden shadow-lg border border-(--tiger-border,#e2e8f0)/30 bg-(--tiger-surface) animate-fade-in-up motion-reduce:animate-none"
    style="--tiger-primary: light-dark(#7c3aed, #c4b5fd); --tiger-primary-foreground: light-dark(#ffffff, #0f172a); --tiger-primary-hover: light-dark(#6d28d9, #ddd6fe); --tiger-primary-disabled: light-dark(#ddd6fe, #5b21b6); --tiger-focus-ring: light-dark(#7c3aed, #c4b5fd);"
  >
    <div class="p2-guest-panel-join hidden md:flex md:w-[42%] p-8 flex-col justify-between text-white relative overflow-hidden">
      <div class="absolute top-0 right-0 w-64 h-64 bg-white/10 dark:bg-white/5 rounded-full blur-2xl -mr-20 -mt-20 pointer-events-none" />
      <div class="absolute bottom-0 left-0 w-80 h-80 bg-pink-400/20 dark:bg-pink-300/10 rounded-full blur-3xl -ml-32 -mb-32 pointer-events-none" />
      <div class="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.05)_1px,transparent_1px)] bg-[size:20px_20px] pointer-events-none" />
      <div class="relative z-10">
        <div class="flex items-center gap-3 mb-8">
          <AppLogo :size="44" class="shadow-lg rounded-xl" />
          <span class="font-bold text-xl tracking-wider">Tigercat Admin</span>
        </div>
        <div class="space-y-6 my-auto pt-6">
          <h2 class="text-2xl font-bold leading-tight">账号已创建</h2>
          <p class="text-pink-100 text-sm">接下来使用新账号登录，即可进入管理后台。</p>
        </div>
      </div>
      <div class="relative z-10 text-xs text-pink-200/80">
        © 2026 Tigercat Team. All rights reserved.
      </div>
    </div>

    <div class="w-full md:w-[58%] p-8 md:p-10 flex flex-col justify-center min-w-0">
      <div class="md:hidden flex items-center justify-center gap-3 mb-6">
        <AppLogo :size="48" class="shadow-md rounded-xl" />
        <h2 class="p2-text-primary text-xl font-bold">Tigercat Admin</h2>
      </div>
      <Card variant="transparent" class="p-0">
      <Result status="success" title="注册成功" sub-title="账号已创建，即将返回登录页">
        <div v-if="autoJumpEnabled" class="mb-4 flex justify-center">
          <Countdown
            :value="countdownTarget"
            format="s"
            suffix="秒"
            title="即将自动返回登录"
            @finish="goToLogin"
          />
        </div>
        <div class="flex justify-center">
          <Button variant="primary" @click="goToLogin">立即登录</Button>
        </div>
      </Result>
      </Card>
    </div>
  </div>
</template>
