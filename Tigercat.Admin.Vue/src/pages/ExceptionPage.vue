<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from '@expcat/tigercat-vue/Button'
import { Result } from '@expcat/tigercat-vue/Result'
import { Countdown } from '@expcat/tigercat-vue/Countdown'
import { Empty } from '@expcat/tigercat-vue/Empty'

const props = defineProps<{
  status: 403 | 404 | 500
}>()

const router = useRouter()

const content = computed(() => {
  if (props.status === 403) {
    return {
      status: '403',
      title: '无权访问',
      subTitle: '当前账号没有访问该页面的权限，请联系管理员分配。',
    } as const
  }
  if (props.status === 404) {
    return {
      status: '404',
      title: '页面不存在',
      subTitle: '访问的地址不存在或已被移动。',
    } as const
  }
  return {
    status: '500',
    title: '服务异常',
    subTitle: '演示场景：会话异常或服务请求失败时，可跳转到此页查看统一兜底。',
  } as const
})

// Reset the countdown when the router reuses this page for another status.
const countdownTarget = ref(Date.now() + 5000)
const autoJumpEnabled = ref(props.status === 404)
watch(() => props.status, (status) => {
  countdownTarget.value = Date.now() + 5000
  autoJumpEnabled.value = status === 404
})
function canGoBack() {
  const state = window.history.state as { back?: unknown; forward?: unknown; position?: number } | null
  if (state?.back != null) return true
  // vue-router 在 push 时为新条目写入 back。replace 和浏览器发起的 hash 跳转会沿用这些历史字段。
  // push 离开当前条目前会写入 forward。back 为空时，按首条目处理带 forward 的条目，
  // 避免在浏览器后退回首条目后再次后退离开应用。
  // 手动改 hash 新建的条目也可能继承这个值。
  if (state?.forward != null) return false
  // position 等于 history.length - 1 时也按首条目处理。
  // 其余情况用长度门槛近似判断，history.length 也包含前进条目。
  return state?.position !== window.history.length - 1 && window.history.length > 2
}

function goHome() {
  autoJumpEnabled.value = false
  router.replace('/dashboard')
}

function goBack() {
  autoJumpEnabled.value = false
  if (canGoBack()) {
    router.back()
  } else {
    router.push('/dashboard')
  }
}
</script>

<template>
  <div class="min-h-screen bg-(--tiger-bg-page,#f8fafc) p-4 flex flex-col items-center justify-center">
    <div class="w-full max-w-md">
      <Result :status="content.status" :title="content.title" :sub-title="content.subTitle">
        <template #extra>
          <div class="flex justify-center gap-2">
            <Button @click="goHome">返回首页</Button>
            <Button variant="outline" @click="goBack">返回上一页</Button>
          </div>
        </template>
        <div class="flex flex-col items-center">
          <Countdown
            v-if="status === 404 && autoJumpEnabled"
            :value="countdownTarget"
            format="s"
            suffix="秒"
            title="即将自动返回首页"
            @finish="goHome"
          />
          <Empty
            v-if="!canGoBack()"
            class="mt-4"
            description="没有可返回的历史记录"
            :show-image="false"
          />
        </div>
      </Result>
    </div>
  </div>
</template>
