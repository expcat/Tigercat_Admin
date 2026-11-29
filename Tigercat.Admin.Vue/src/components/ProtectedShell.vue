<script setup lang="ts">
import { inject } from 'vue'
import { Alert } from '@expcat/tigercat-vue/Alert'
import { Form } from '@expcat/tigercat-vue/Form'
import { FormItem } from '@expcat/tigercat-vue/FormItem'
import { Input } from '@expcat/tigercat-vue/Input'
import { Modal } from '@expcat/tigercat-vue/Modal'
import MainLayout from './MainLayout.vue'
import type { Session, ThemePreferences } from '../utils'

const session = inject<import('vue').Ref<Session | null>>('session')!
const changeForm = inject<import('vue').Ref<{ oldPassword: string; newPassword: string }>>('changeForm')!
const changeOpen = inject<import('vue').Ref<boolean>>('changeOpen')!
const changeError = inject<import('vue').Ref<string>>('changeError')!
const changeSaving = inject<import('vue').Ref<boolean>>('changeSaving')!
const handleLogout = inject<() => void>('handleLogout')!
const handleChangePassword = inject<() => Promise<false | void>>('handleChangePassword')!
const themePrefs = inject<import('vue').Ref<ThemePreferences>>('themePrefs')!
const toggleThemeMode = inject<() => void>('toggleThemeMode')!
const updateTheme = inject<(prefs: ThemePreferences) => void>('updateTheme')!

function closeChangeModal() {
  if (changeSaving.value) return
  changeOpen.value = false
  changeError.value = ''
  changeForm.value = { oldPassword: '', newPassword: '' }
}

function handleChangeOpen(open: boolean) {
  if (open) changeOpen.value = true
  else closeChangeModal()
}
</script>

<template>
  <MainLayout
    :session="session"
    :theme-prefs="themePrefs"
    @logout="handleLogout"
    @change-password="changeOpen = true"
    @toggle-theme="toggleThemeMode"
    @update-theme="updateTheme"
  >
    <RouterView v-slot="{ Component }">
      <Suspense>
        <template #default>
          <component :is="Component" />
        </template>
        <template #fallback>
          <div class="flex items-center justify-center h-full min-h-50">
            <div class="p2-text-secondary">加载中...</div>
          </div>
        </template>
      </Suspense>
    </RouterView>

    <Modal
      :open="changeOpen"
      @update:open="handleChangeOpen"
      title="修改密码"
      :closable="!changeSaving"
      :keyboard="!changeSaving"
      :mask-closable="!changeSaving"
      show-default-footer
      ok-text="确认修改"
      cancel-text="取消"
      @ok="handleChangePassword"
      @cancel="closeChangeModal"
    >
      <Alert v-if="changeError" type="error" title="密码修改失败" :description="changeError" class="mb-4" />
      <Form :model-value="changeForm" :label-width="88">
        <FormItem name="oldPassword" label="旧密码">
          <Input
            type="password"
            auto-complete="current-password"
            v-model="changeForm.oldPassword"
            placeholder="请输入旧密码"
          />
        </FormItem>
        <FormItem name="newPassword" label="新密码">
          <Input
            type="password"
            auto-complete="new-password"
            v-model="changeForm.newPassword"
            placeholder="请输入新密码"
          />
        </FormItem>
      </Form>
    </Modal>
  </MainLayout>
</template>
