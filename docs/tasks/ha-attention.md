# Household attention in Home Assistant

The read-only `binary_sensor.domus_attention_required` is on when Domus finds
an overdue task or a product whose available stock is below its replenishment
minimum. Overview and Pantry provide the details needed to take action.

## Enable

1. A household administrator reviews the people allowed to read entities in the
   receiving Home Assistant instance and authorizes sharing with that audience.
   Dashboard and card visibility controls where the alert appears. Home Assistant
   Recorder may keep earlier states.
2. Obtain the installation UUID and channel as in the
   [Family points setup guide](ha-weekly-family-points.md#enable). Generate a
   new 32-byte random secret encoded as 64 lowercase hexadecimal characters.
   The bearer is `<installation-uuid>.<channel>.attention.<secret>`. Compute its
   lowercase SHA-256 digest without the `Bearer ` prefix or a trailing newline.
   Keep the bearer private.
3. Set `ha_attention_digest` in Domus Supervisor options or
   `DOMUS_HA_ATTENTION_DIGEST` in the private standalone service environment.
   Restart Domus to apply the configuration.
4. Add a Domus integration entry and choose **Household attention (read-only)**.
   Use the private Home Assistant app address on port `8100` for Supervisor or
   the Domus HTTPS origin for standalone. Enter the bearer and confirm that the
   household administrator has authorized the receiving audience.

## Read and recover

The `reasons` attribute lists `overdue_tasks` for overdue work and
`low_stock_products` for available stock below the minimum, in that order when
both apply. Available stock accounts for reservations. A successful empty read
shows off. A failed read shows unavailable and hides the reasons until the next
successful refresh. Home Assistant refreshes the projection once per minute.

To rotate the secret, change the digest in Domus, restart and reconfigure the
same Home Assistant entry. To revoke access, remove the digest and restart
Domus, then remove the entry. Review Home Assistant history for prior states.

## Atención del hogar en Home Assistant

El sensor de solo lectura se activa cuando hay tareas vencidas o cuando las
existencias disponibles de un producto, descontadas las reservas, están por
debajo de su mínimo. Los motivos son `overdue_tasks` y `low_stock_products`.
Consulta Resumen o Despensa en Domus para ver los detalles y actuar.

La persona que administra el hogar debe autorizar a quienes puedan leer
entidades en esa instancia de Home Assistant. La visibilidad de paneles y
tarjetas controla dónde aparece la alerta. El historial puede conservar estados
anteriores. Genera un permiso propio con el formato del paso 2, configura su
resumen en Domus y reinícialo. Elige **Atención del hogar (solo lectura)** en la
integración, introduce la dirección y el permiso y confirma quién puede verlo.

El sensor queda apagado cuando la lectura se completa sin motivos. Si falla,
queda no disponible y los motivos se ocultan hasta recuperar la conexión.
Para revocar el permiso, elimina el resumen, reinicia Domus y retira la entrada.
