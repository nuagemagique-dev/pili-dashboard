<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { Person } from '@/lib/fleet'
import { ago } from '@/lib/format'
import { call, codeOf } from '@/lib/http'
import { LANGS, LANG_NAMES, lang, t } from '@/lib/i18n'
import { useQuery } from '@/lib/query'
import { me } from '@/lib/session'
import { attempt, reason, say } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'

/** Who can open which restaurant. */
const people = useQuery(
  () => 'people',
  () => call<Person[]>('GET', '/api/people'),
)
const search = ref('')
const shown = computed(() => {
  const wanted = search.value.trim().toLowerCase()
  return (people.data.value ?? []).filter((p) =>
    [p.email, p.name, ...p.restaurants.map(nameOf)].some((x) => x.toLowerCase().includes(wanted)),
  )
})
const nameOf = (slug: string): string =>
  me.value?.restaurants.find((r) => r.slug === slug)?.name ?? slug

const open = ref(false)
const removing = ref(false)
const current = ref<Person | null>(null)
const form = reactive({ email: '', name: '', lang: 'fr', restaurants: [] as string[] })
const problem = ref('')
const busy = ref(false)

const edit = (person: Person | null): void => {
  current.value = person
  problem.value = ''
  removing.value = false
  Object.assign(form, {
    email: person?.email ?? '',
    name: person?.name ?? '',
    lang: person?.lang ?? lang.value,
    restaurants: [...(person?.restaurants ?? [])],
  })
  open.value = true
}
const save = async (): Promise<void> => {
  const was = current.value
  const name = form.name.trim()
  problem.value = ''
  busy.value = true
  try {
    if (was) await call('PATCH', `/api/people/${was.id}`, { name, restaurants: form.restaurants })
    else await call('POST', '/api/people', { ...form, email: form.email.trim(), name })
    open.value = false
    say(t(was ? 'saved' : 'people.invited'))
    await people.reload()
  } catch (error) {
    const code = codeOf(error)
    problem.value = ['email_invalid', 'email_known'].includes(code)
      ? t(`error.${code}`)
      : reason(error)
  } finally {
    busy.value = false
  }
}
const remove = async (): Promise<void> => {
  const id = current.value?.id ?? ''
  if (await attempt(() => call('DELETE', `/api/people/${id}`), t('people.removed'))) {
    open.value = false
    await people.reload()
  }
}
const reset = async (): Promise<void> => {
  const id = current.value?.id ?? ''
  if (await attempt(() => call('DELETE', `/api/people/${id}/totp`), t('people.totpReset'))) {
    open.value = false
    await people.reload()
  }
}
</script>

<template>
  <div class="head">
    <h1>{{ t('nav.people') }}</h1>
    <button class="btn go" type="button" @click="edit(null)">
      <Icon name="plus" />{{ t('people.invite') }}
    </button>
  </div>
  <label class="find"
    ><Icon name="search" /><input
      v-model="search"
      type="search"
      :placeholder="t('people.search')"
      :aria-label="t('people.search')"
  /></label>
  <State :query="people" />
  <section v-if="people.data.value" class="card flush">
    <p v-if="!shown.length" class="mute">{{ t('nothingFound') }}</p>
    <div class="rows">
      <button
        v-for="p in shown"
        :key="p.id"
        type="button"
        class="row"
        :disabled="p.super"
        @click="edit(p)"
      >
        <span class="grow">
          <b class="clip">{{ p.name || p.email }}</b><br />
          <span class="t14 mute">{{
            p.super ? t('people.all') : p.restaurants.map(nameOf).join(', ') || t('people.none')
          }}</span>
        </span>
        <span class="t14 mute right">{{
          p.lastSeenAt ? ago(p.lastSeenAt * 1000) : t('people.never')
        }}</span>
        <Icon v-if="!p.super" name="chevron-right" />
      </button>
    </div>
  </section>

  <Sheet v-model="open" :title="current ? current.email : t('people.invite')">
    <form v-if="!removing" class="stack" novalidate @submit.prevent="save">
      <label v-if="!current" class="field"
        ><span>{{ t('signin.address') }}</span>
        <input
          v-model="form.email"
          type="email"
          inputmode="email"
          autocapitalize="none"
          autocomplete="off"
      /></label>
      <p v-if="problem" class="err-text" role="alert">{{ problem }}</p>
      <label class="field"
        ><span>{{ t('people.name') }}</span><input v-model="form.name" autocomplete="off"
      /></label>
      <label v-if="!current" class="field"
        ><span>{{ t('account.language') }}</span>
        <select v-model="form.lang">
          <option v-for="l in LANGS" :key="l" :value="l">{{ LANG_NAMES[l] }}</option>
        </select></label
      >
      <fieldset class="rows bare">
        <legend class="strong">{{ t('people.opens') }}</legend>
        <label v-for="r in me?.restaurants" :key="r.slug" class="switch">
          <span class="grow">{{ r.name }}</span>
          <input v-model="form.restaurants" type="checkbox" role="switch" :value="r.slug" /><i
            aria-hidden="true"
          />
        </label>
      </fieldset>
      <p v-if="!current" class="t14 mute">{{ t('people.inviteHelp') }}</p>
      <button
        class="btn go"
        :disabled="busy || (!current && (!form.email.trim() || !form.restaurants.length))"
      >
        {{ current ? t('save') : t('people.send') }}
      </button>
      <button v-if="current?.totp" class="btn" type="button" @click="reset">
        {{ t('people.resetTotp') }}
      </button>
      <button v-if="current" class="btn bad" type="button" @click="removing = true">
        <Icon name="trash" />{{ t('people.remove') }}
      </button>
    </form>
    <div v-else class="stack">
      <p>{{ t('people.removeAsk', { email: current?.email }) }}</p>
      <button class="btn bad" type="button" @click="remove">{{ t('people.remove') }}</button>
      <button class="btn" type="button" @click="removing = false">{{ t('back') }}</button>
    </div>
  </Sheet>
</template>
