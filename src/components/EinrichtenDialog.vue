<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Password from 'primevue/password';
import { useRestoreStore } from '@/stores/restore';
import { useSitzungStore } from '@/stores/sitzung';

/** Rückfrage nach dem Wiederherstellen: Schema in die Konfiguration des SVWS-Servers aufnehmen? */
const restore = useRestoreStore();
const sitzung = useSitzungStore();
const frage = computed(() => restore.einrichtenFrage);
const absendbar = computed(() => restore.einrichtenBenutzer.trim() !== '' && restore.einrichtenKennwort !== '' && !restore.richtetEin);

async function einrichten(): Promise<void> {
  if (absendbar.value && (await restore.einrichten())) await sitzung.schemataLaden();
}
</script>

<template>
  <Dialog
    :visible="frage !== null"
    modal
    header="Schema am SVWS-Server einrichten?"
    :closable="!restore.richtetEin"
    :close-on-escape="!restore.richtetEin"
    :style="{ width: '40rem' }"
    @update:visible="(v: boolean) => !v && restore.einrichtenSchliessen()"
  >
    <form v-if="frage" id="einrichten-formular" class="restore" autocomplete="off" @submit.prevent="einrichten">
      <p>
        „<strong>{{ frage.schema }}</strong>“ ist wiederhergestellt, steht aber nicht in der Konfiguration des SVWS-Servers.
        Benutzer können sich dort erst anmelden, wenn es eingerichtet ist.
      </p>
      <p class="gedaempft">
        Der Server greift mit einem eigenen Datenbankbenutzer auf das Schema zu (nicht „root“). Gibt es ihn schon, geben Sie
        sein bisheriges Kennwort an, sonst wird er neu angelegt. Er erhält alle Rechte auf dieses Schema. Der SVWS-Server
        speichert die Angaben in seiner Konfiguration, dieses Programm speichert das Kennwort nicht.
      </p>
      <div class="feld">
        <label for="einrichten-benutzer">Datenbankbenutzer des Schemas</label>
        <InputText
          id="einrichten-benutzer"
          v-model="restore.einrichtenBenutzer"
          spellcheck="false"
          autocomplete="off"
          placeholder="z. B. SVWSAdmin"
          :disabled="restore.richtetEin"
          fluid
        />
      </div>
      <div class="feld">
        <label for="einrichten-kennwort">Kennwort</label>
        <Password
          v-model="restore.einrichtenKennwort"
          input-id="einrichten-kennwort"
          :feedback="false"
          toggle-mask
          autocomplete="new-password"
          :disabled="restore.richtetEin"
          fluid
        />
      </div>
      <Message v-if="restore.einrichtenFehler" severity="error" :closable="false" role="alert">{{ restore.einrichtenFehler }}</Message>
    </form>
    <template #footer>
      <Button label="Nicht einrichten" severity="secondary" text :disabled="restore.richtetEin" @click="restore.einrichtenSchliessen()" />
      <Button type="submit" form="einrichten-formular" label="Einrichten" icon="pi pi-server" :loading="restore.richtetEin" :disabled="!absendbar" />
    </template>
  </Dialog>
</template>
