# Plan: horas del chart en el huso del navegador

> **Estado: implementado (2026-12-23)** — T1…T4 completados con TDD (ver «Notas de
> implementación» al final).
>
> **Objetivo:** mostrar las horas en el **huso del navegador** en toda la UI de presentación
> (eje del chart, etiqueta del crosshair, leyenda y listas/tablas), **sin tocar la capa de
> datos**: los timestamps siguen siendo epoch ms en UTC y las peticiones al proveedor, el
> guardado y `buildRange` no cambian.
>
> **Fuentes:** API de lightweight-charts v5 (`timeScale.tickMarkFormatter`,
> `localization.timeFormatter`, `localization.dateFormat` — `typings.d.ts:3343/4441`), código
> actual (`src/components/utils/chartFormat.ts` → `toISOString()`, i.e. UTC; sin
> `tickMarkFormatter` ⇒ el eje lo formatea la librería en UTC).
>
> **Rama:** `chart-local-timezone` (creada desde `main`).
>
> **Alcance de ficheros:** `src/components/utils/chartFormat.ts`,
> `src/components/utils/chartSetup.ts`, `src/components/organisms/CandleChart.tsx` y los
> call sites que reciben su timeframe (`IndicatorPanel`/`ProfileSettingsPanel`, `ReplayPanel`,
> `BacktestResults`, `ExperimentHistoryPanel`) + `vitest.config.ts` y tests. **No** toca
> `src/domain/**`, `src/api/**` ni `src/storage/**` ⇒ `docs/domain-diagram.md` **no** cambia.

## 1. Contexto

Todo lo que se muestra hoy está en UTC:

- `formatChartTime(ms)` hace `toISOString().slice(0, 16)` → lo usan la leyenda del chart, la
  lista de perfiles, alertas, replay, test-forward, resultados/historial de backtest y el log de
  sesión.
- lightweight-charts formatea el **eje de tiempo** y la **etiqueta del crosshair** en UTC por
  defecto (no hay `tickMarkFormatter` ni `localization.timeFormatter`).

El sistema trabaja con **epoch ms** en todas partes (dominio, storage, API, primitivas), así que
el huso es una decisión pura de presentación: cambiarlo no afecta a qué datos se piden ni a cómo
se guardan.

## 2. Decisiones

| #   | Decisión               | Elección                                                                                                                                                                                                                                                                                                                    | Origen  |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| D1  | Alcance                | **Toda la UI de presentación** (eje, crosshair, leyenda, listas y tablas). La capa de datos queda intacta (epoch ms UTC)                                                                                                                                                                                                    | Usuario |
| D2  | API de formato         | `formatChartTime(ms, timeframe?)`: **sin timeframe ⇒ huso del navegador**; **con timeframe ⇒ UTC si es `1d`**, si no el navegador. Un solo parámetro y una sola regla, sin zonas expuestas                                                                                                                                  | Plan    |
| D3  | Eje de tiempo          | `timeScale.tickMarkFormatter` con regla **por tipo de tick**: ticks de **fecha** (`Year`/`Month`/`DayOfMonth`) en **UTC** —el día del exchange, así no hay días fantasma en `1d`— y ticks de **hora** (`Time`/`TimeSeconds`) en el **navegador**                                                                            | Plan    |
| D4  | Etiqueta del crosshair | `localization.timeFormatter` con la regla de D2 (usa el `timeframe` del chart; se re-aplica con `chart.applyOptions` al cambiar de TF)                                                                                                                                                                                      | Plan    |
| D5  | Quién pasa su TF       | Los puntos **anclados a velas** que ya tienen (o les sobra una prop para tener) el timeframe: leyenda del chart, lista de perfiles (`data.timeframe`), replay (`timeframe` ✓), resultados e historial de backtest (`experiment.timeframe` ✓). El resto —alertas, log de sesión— muestra **eventos** y queda en el navegador | Plan    |
| D6  | Tests                  | `env: { TZ: 'UTC' }` en `vitest.config.ts` (determinismo en CI; **las aserciones existentes no cambian**, porque local = UTC) + tests que flipean `process.env.TZ` para probar el desfase (verificado: Node e `Intl` lo respetan)                                                                                           | Plan    |
| D7  | Intactos               | `buildRange` (fechas del panel → UTC), repositorios, proveedores, `fingerprint`, almacenamiento: **cero cambios** (requisito explícito)                                                                                                                                                                                     | Usuario |

## 3. Diseño

### 3.1 `chartFormat.ts`

```ts
/** Huso de presentación de un instante anclado a velas: UTC en `1d`, navegador en el resto. */
export function formatChartTime(ms: number, timeframe?: Timeframe): string

/** Etiqueta del eje: fecha (año/mes/día) en UTC, hora en el navegador (D3). */
export function formatAxisTick(ms: number, tickMarkType: TickMarkType, locale: string): string

/** Etiqueta del crosshair (misma regla que la leyenda, D2/D4). */
export function formatCrosshairTime(ms: number, timeframe?: Timeframe): string
```

- Implementación con **getters de `Date`** (`getHours` vs `getUTCHours`): cero coste, sin
  variación por locale y forma **idéntica** a la de hoy (`YYYY-MM-DD HH:mm`, con relleno de
  ceros). Solo los nombres de mes del eje usan `Intl.DateTimeFormat` (cacheado por locale).
- `timeframe === Timeframe.DAY` ⇒ UTC; cualquier otro (o ausente) ⇒ navegador.

### 3.2 `chartSetup.ts`

```ts
createChart(container, {
  …,
  timeScale: { …, tickMarkFormatter: (time, type, locale) => formatAxisTick(time * 1000, type, locale) },
  localization: { timeFormatter: (time) => formatCrosshairTime(time * 1000, timeframe) },
})
```

- El crosshair depende del TF (D4): `CandleChart` re-aplica esa opción con
  `chart.applyOptions({ localization: { timeFormatter } })` en un effect con `[timeframe]`
  (mismo patrón que el contador de cierre).
- El formatter del eje es **estático** (la regla por tipo de tick no necesita el TF).

### 3.3 Call sites con timeframe (D5)

| Dónde                         | Cómo llega el TF                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| Leyenda del chart             | prop `timeframe` (ya existe)                                                                |
| Lista de perfiles             | `IndicatorPanel` recibe `data.timeframe` y se lo pasa a `ProfileSettingsPanel` (prop nueva) |
| Panel de replay               | prop `timeframe` (ya existe)                                                                |
| Resultados/historial backtest | `experiment.timeframe` / `snapshot.timeframe` (ya se leen en la tabla)                      |

El resto de call sites sigue llamando `formatChartTime(ms)` → navegador (D5).

## 4. Alternativas descartadas

| Alternativa                                    | Por qué se descarta                                                                                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Cambiar solo el chart                          | La lista de perfiles/alertas del sidebar diría otra hora que el eje para el mismo instante (decisión del usuario: toda la UI) |
| Todo en el navegador, también en `1d`          | Las velas diarias abren a 00:00 UTC: en offsets negativos el eje de fechas se leería un día antes (días fantasma)             |
| Ajuste UTC/navegador en la UI                  | Opción que el usuario no eligió; queda en §8                                                                                  |
| Zona inyectable por parámetro (`{ timeZone }`) | API más genérica pero expone detalles de zona; los getters de `Date` cubren los dos casos reales y son gratis                 |
| Cambiar `buildRange`/storage al huso local     | Rompe datos (requisito explícito: solo presentación)                                                                          |
| Regla «UTC si el instante es medianoche UTC»   | Una vela de 1h a 00:00 UTC en un gráfico intradía se desincronizaría de sus vecinas                                           |

## 5. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — Formato** (`test/components/utils/chartFormat.test.ts`):
  - `formatChartTime(ms)` con `process.env.TZ = 'Asia/Tokyo'` y con `'America/New_York'` →
    desfase correcto y forma `YYYY-MM-DD HH:mm` (se restaura el TZ en `finally`);
  - con `Timeframe.DAY` → UTC **aunque** el navegador esté en Tokio; con `1h` → navegador;
  - `formatAxisTick`: tipos de fecha en UTC, tipos de hora en el navegador (con el TZ
    flippeado); nombres de mes cacheados por locale.
- **T2 — Chart** (`CandleChart.test.tsx`): `createChart` se llama con `tickMarkFormatter` y
  `localization.timeFormatter`; cambiar `timeframe` re-aplica `localization`; la leyenda con
  `1d` muestra UTC y con `1h` muestra el navegador (con TZ flippeado); la aserción existente
  `'1970-01-01 00:00'` sigue en verde con `TZ=UTC`.
- **T3 — Call sites**: `IndicatorPanel` pasa `timeframe` a `ProfileSettingsPanel` (el panel
  formatea con esa regla); replay/backtest/historial pasan su TF (test de plumbing —bajo
  `TZ=UTC` la regla no distingue, la prueba del desfase vive en T1—).
- **T4 — Documentación** (§9).

## 6. Invariantes

- **Datos intactos**: epoch ms en UTC en dominio, API y storage; `buildRange` sigue parseando
  las fechas del panel en UTC; ninguna petición cambia de parámetros.
- **Forma estable**: `formatChartTime` sigue produciendo `YYYY-MM-DD HH:mm` (solo cambia el
  desfase) ⇒ los tests existentes no se reescriben.
- **Determinismo**: `TZ=UTC` en el entorno de Vitest; el desfase se prueba con un TZ explícito.
- **Un solo punto de verdad**: la regla de huso vive en `chartFormat.ts` (D2/D3), no replicada
  en cada call site.
- Sin cambios en `src/domain/**`, `src/api/**` ni `src/storage/**` ⇒ `domain-diagram.md` intacto.

## 7. Riesgos conocidos

- **Fecha local vs día del exchange**: en un gráfico intradía la leyenda muestra la fecha local
  del instante mientras un tick de fecha del eje marca el día UTC; coherentes por separado
  (instante real vs día del exchange), documentado aquí para que no parezca un bug.
- **Rendimiento**: el eje formatea por tick con getters (barato); `Intl` solo para meses.
- **Tests que flipean `process.env.TZ`**: si un test lo deja puesto, contamina al siguiente →
  siempre en `finally` (o `afterEach` de ese bloque).
- `timeframe` ausente (renders de prueba, pestañas sin TF) ⇒ navegador: comportamiento razonable
  y consistente con D5.

## 8. Fuera de alcance (v2+)

- Ajuste **UTC / navegador** en la UI con persistencia (la opción que no se eligió).
- Huso del **exchange por instrumento** (como TV, que por defecto usa el del exchange).
- Segundos visibles y formato de fecha personalizables por el usuario.
- Puntos sin TF a mano (alertas, log de sesión en test-forward) → siguen en el navegador.

## 9. Documentación al terminar

- `docs/proyectstate.md`: sección nueva «Plan: horas del chart en el huso del navegador
  (completa, AAAA-MM-DD)» con la tabla de módulos e invariantes.
- Este plan: estado _implementado_ + notas de implementación (T1…T4 y deltas).
- `pnpm format` (Markdown incluido) y los cuatro comandos de AGENTS.md en verde; `pnpm docs:check`.
- Mensaje de commit sugerido (AGENTS.md §Git: no se hace commit):
  `feat: display chart times in the browser timezone`

## 10. Notas de implementación

**T1…T4 completados con TDD (2026-12-23)** — `pnpm test && pnpm typecheck && pnpm format:check &&
pnpm imports:check` en verde (**1892 tests**, 133 ficheros; **+12** de este plan).

- **T1 — Formato**: `formatChartTime(ms, timeframe?)`, `formatCrosshairTime` y `formatAxisTick`
  en `chartFormat.ts` (+8 tests, con `withTz` flippeando `Asia/Tokyo` y `America/New_York`) y
  `TZ=UTC` en `vitest.config.ts` (`test.env`) para que las aserciones existentes no cambien.
- **T2 — Chart**: `tickMarkFormatter` + `localization.timeFormatter` en `createCandleChart`, con
  `crosshairTimeFormatter(timeframe)` re-aplicado por `applyOptions` en un effect con
  `[timeframe]`; la leyenda pasa el `timeframe` (+2 tests).
- **T3 — Call sites**: prop `timeframe` hasta `ProfileSettingsPanel` (desde `data.timeframe`),
  y `ReplayPanel`/`BacktestResults`/`ExperimentHistoryPanel` pasan el suyo (+2 tests con el huso
  flippeado, que prueban la regla de verdad).
- **T4 — Documentación**: `proyectstate.md` y este plan.

Tres detalles que resuelven dudas del borrador:

1. **Etiqueta del crosshair**: en intradía muestra **solo la hora local** (`HH:mm`) y en `1d` la
   fecha UTC (`YYYY-MM-DD`) — misma división de trabajo que la leyenda (que sí lleva fecha y
   hora completa) y sin ensuciar el eje.
2. **`TickMarkType` en el mock**: el formatter del eje importa el enum en runtime, así que
   `test/support/lightweightChartsMock.ts` exporta la réplica con los mismos valores `0…4` (patrón
   ya usado con `ColorType`/`CrosshairMode`).
3. **`test/support/timezone.ts`** centraliza el flip de `process.env.TZ` (`withTz` + `restoreTz`)
   para que ningún test lo deje puesto; lo comparten `chartFormat.test` e `IndicatorPanel.test`.

Residuo (§8, confirmado al implementar): `TestForwardSessionView`, `SessionLog` y la lista de
alertas no tienen el timeframe a mano y quedan en el navegador.
