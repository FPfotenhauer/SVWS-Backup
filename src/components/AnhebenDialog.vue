<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import ProgressBar from 'primevue/progressbar';
import { useRestoreStore } from '@/stores/restore';
import { useSitzungStore } from '@/stores/sitzung';

/** Rückfrage nach dem Wiederherstellen: Schema auf die Revision des SVWS-Servers anheben? */
const restore = useRestoreStore();
const sitzung = useSitzungStore();
const frage = computed(() => restore.anhebenFrage);

async function anheben(): Promise<void> {
  await restore.anheben();
  // Auch nach einem Fehler: Das Schema kann teilweise verändert sein.
  await sitzung.schemataLaden();
}
</script>

<template>
  <Dialog
    :visible="frage !== null"
    modal
    header="Schema auf die aktuelle Revision anheben?"
    :closable="!restore.hebtAn"
    :close-on-escape="!restore.hebtAn"
    :style="{ width: '40rem' }"
    @update:visible="(v: boolean) => !v && restore.anhebenSchliessen()"
  >
    <div v-if="frage" class="restore">
      <p>
        „<strong>{{ frage.schema }}</strong>“ ist wiederhergestellt und hat die Revision <strong>{{ frage.von }}</strong>. Der
        SVWS-Server arbeitet mit Revision <strong>{{ frage.auf }}</strong>.
      </p>
      <div v-if="restore.hebtAn" class="laeuft" role="status">
        <p>Der SVWS-Server hebt das Schema an. Das kann einige Minuten dauern und lässt sich nicht abbrechen.</p>
        <ProgressBar mode="indeterminate" style="height: 0.6rem" />
      </div>
      <Message v-else-if="restore.anhebenFehler" severity="error" :closable="false" role="alert">{{ restore.anhebenFehler }}</Message>
      <p v-else class="gedaempft">
        Das Anheben lässt sich nicht rückgängig machen; die Sicherungsdatei bleibt unverändert. Ohne Anheben bleibt das Schema
        auf Revision {{ frage.von }}. Sie können es über die Meldung im Bereich „Status“ später nachholen, solange Sie
        angemeldet sind.
      </p>
    </div>
    <template #footer>
      <template v-if="restore.anhebenFehler && !restore.hebtAn">
        <Button label="Schließen" @click="restore.anhebenSchliessen()" />
      </template>
      <template v-else>
        <Button label="Nicht anheben" severity="secondary" text :disabled="restore.hebtAn" @click="restore.anhebenSchliessen()" />
        <Button :label="`Auf Revision ${frage?.auf} anheben`" icon="pi pi-arrow-up" :loading="restore.hebtAn" @click="anheben" />
      </template>
    </template>
  </Dialog>
</template>
