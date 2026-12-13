# Completion history in Home Assistant

The **Domus Completion History** calendar shows when tasks were performed. Each
marker uses the task title recorded for that performance and starts at its actual
performed time. A reopened task that is performed again has another marker.
Enable **Domus Schedule** separately to see planned work and due dates.

## Enable

1. A household administrator authorizes the people allowed to read calendars in
   the receiving Home Assistant instance. They will be able to see recorded task
   titles and actual performance times.
2. Obtain the installation UUID and channel as in the
   [Family points setup guide](ha-weekly-family-points.md#enable). Generate a new
   32-byte random secret encoded as 64 lowercase hexadecimal characters. The
   bearer is `<installation-uuid>.<channel>.completion-history.<secret>`.
   Compute its lowercase SHA-256 digest without the `Bearer ` prefix or a trailing
   newline. Keep the bearer private.
3. Set `ha_completion_history_digest` in Domus Supervisor options or
   `DOMUS_HA_COMPLETION_HISTORY_DIGEST` in the private standalone service
   environment. Restart Domus to apply the setting.
4. Install or update the complete [Domus companion folder](../../custom_components/domus_calendar/manifest.json)
   to version `0.6.0` or later in Home Assistant's configuration directory.
   Restart Core. In **Settings → Devices & services → Add integration**,
   choose **Domus**, then **Completion history (read-only)**.
   Use the private Home Assistant app address on port `8100` for Supervisor or
   the Domus HTTPS origin for standalone. Enter the bearer and confirm that the
   household administrator authorized the audience.

## Read and recover

Open the history calendar in Home Assistant and choose a date range. An empty
successful read has no events. If Home Assistant cannot retrieve the complete
range, check the grant and the Domus address, then retry. Select a shorter range
when the request exceeds 90 days or the complete result exceeds 1,000 events.
Use Domus for details beyond the title and time or to change a task.

Rotate the secret by changing its digest in Domus, restarting Domus and
reconfiguring the same Home Assistant entry. The calendar keeps its entity
identity. To revoke access, remove the digest and restart Domus, then remove the
Home Assistant entry. The receiving instance controls information it already
received.

## Historial de realizaciones en Home Assistant

El calendario **Historial de realizaciones de Domus** muestra cuándo se
realizaron las tareas, con el título registrado en cada realización. Si se
reabre y se vuelve a realizar una tarea, cada realización tiene su propio
marcador. Activa la **Agenda de Domus** por separado para ver la planificación
y los vencimientos.

La persona que administra el hogar autoriza a quienes puedan leer calendarios
en esa instancia de Home Assistant. Genera un permiso propio según el paso 2,
configura su resumen en Domus y reinícialo. Instala o actualiza la integración
Domus según el paso 4 y reinicia Core. Elige **Historial de realizaciones
(solo lectura)** y confirma quién puede verlo.

Una lectura completa sin realizaciones muestra un calendario vacío. Si falla,
revisa la dirección de Domus y el permiso antes de volver a intentarlo. Acorta
el intervalo si supera 90 días o contiene más de 1.000 eventos. Para revocar el
permiso, elimina el resumen, reinicia Domus y retira la entrada.
