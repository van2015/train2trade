# Casos de uso

> Catálogo de casos de uso derivado del código y de la documentación del proyecto
> ([`architecture.md`](./architecture.md), [`proyectstate.md`](./proyectstate.md),
> [`tutorial-estrategias.md`](./tutorial-estrategias.md) y los planes de fase/feature).
>
> **Documento agnóstico de tecnología**: describe qué hace el usuario, qué recibe a cambio y qué
> puede salir mal, sin nombrar herramientas, frameworks ni proveedores. La relación entre casos está
> en el diagrama de la §4; la trazabilidad con la arquitectura, en la §5.

## 1. Qué es un caso de uso aquí

Un **caso de uso** es un conjunto de secuencias de pasos que aportan valor al usuario. No es una
pantalla ni una función suelta: es el recorrido completo desde una necesidad del usuario hasta un
resultado que le interesa, incluidas sus variantes (alternativas, errores y recuperaciones).

Cada caso declara:

| Campo               | Significado                                                           |
| ------------------- | --------------------------------------------------------------------- |
| **Objetivo**        | El valor que obtiene el usuario al completar el caso                  |
| **Actor**           | Quién inicia y controla la secuencia                                  |
| **Precondiciones**  | Lo que debe ser cierto antes de empezar                               |
| **Flujo principal** | Los pasos encadenados que producen el valor                           |
| **Variantes**       | Alternativas y errores que no impiden alcanzar (o recuperar) el valor |
| **Postcondiciones** | Lo que queda cierto al terminar                                       |

Ciclos de usuario: varios casos se encadenan en bucles de valor (diseñar → ejecutar → analizar →
ajustar → re-ejecutar). El diagrama de la §4 muestra esas encadenamientos.

**Fuera de alcance de este catálogo** (no existen hoy): ejecución real en un mercado, cuentas de
usuario, almacenamiento compartido entre equipos, importación de más formatos de datos y detección
de huecos en una serie completa.

## 2. Actores

| Actor                            | Papel                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Analista**                     | Actor principal: ejecuta todos los casos de uso, decide y observa resultados.                  |
| **Fuente de datos de mercado**   | Actor secundario: suministra velas históricas bajo petición; puede fallar o no tener el rango. |
| **Almacenamiento del equipo**    | Actor secundario: conserva datos, estrategias y experimentos entre sesiones; puede degradarse. |
| **Fichero de datos del usuario** | Actor secundario: aporta velas directamente, sin pasar por la fuente externa.                  |

## 3. Catálogo de casos de uso

### Bloque A — Datos de mercado

#### UC-01 · Obtener velas históricas de un instrumento

- **Objetivo**: disponer de la serie de precios de un activo para analizarla y experimentar sobre
  ella, sin repetir la descarga en cada sesión.
- **Actor**: Analista (con la Fuente de datos como colaborador).
- **Precondiciones**: hay un instrumento identificado y un rango de fechas con sentido.

**Flujo principal**

1. Elegir el instrumento (con sugerencias de los disponibles).
2. Elegir la resolución temporal (una vela cada…).
3. Elegir el rango de fechas: desde / hasta.
4. Solicitar la descarga.
5. El sistema calcula qué falta en el rango (tras leer lo ya almacenado), lo pide por partes a la
   fuente, lo normaliza al modelo interno y lo guarda.
6. El gráfico muestra las velas del rango.

**Variantes**

- **Sin volver a pedirlos**: si la serie ya está almacenada, se usa directamente.
- **Rango invertido o vacío**: se avisa antes de pedir nada; no se pierde lo anterior.
- **La fuente falla o no tiene el rango**: se muestra el error y se conserva la serie que ya se
  tenía.
- **Rango largo**: se obtiene por partes (páginas de hasta 1000 velas) hasta cubrir el rango pedido;
  solo se pide lo que falta. La ventana además auto-carga su rango visible hasta el ancho máximo de
  ventana (hoy no hay «cargar más» manual).

**Postcondiciones**: la serie queda consultable por instrumento, resolución y rango, y reutilizable
por el análisis y los experimentos.

#### UC-02 · Importar velas desde un fichero del usuario

- **Objetivo**: trabajar con datos propios cuando la fuente externa no llega (otro mercado,
  otra resolución, extracciones propias).
- **Actor**: Analista.
- **Precondiciones**: el usuario dispone de un fichero de texto con una fila por vela.

**Flujo principal**

1. Abrir el panel de importación.
2. Elegir el fichero.
3. El sistema lo lee, detecta el separador y parsea cada fila.
4. Si las filas son válidas, las velas quedan almacenadas y visibles en el gráfico.

**Variantes**

- **Fichero inválido o filas malformadas**: se informa el motivo, **no se guarda nada** y el
  usuario puede corregir el fichero y reintentar.

**Postcondiciones**: la serie importada se comporta igual que una descargada (análisis,
indicadores y experimentos).

### Bloque B — Análisis técnico

#### UC-03 · Inspeccionar el comportamiento del precio

- **Objetivo**: entender qué ha hecho un activo antes de diseñar nada sobre él.
- **Actor**: Analista.
- **Precondiciones**: hay velas visibles (UC-01 o UC-02).

**Flujo principal**

1. Abrir la vista de gráfico.
2. Leer velas y volumen; al pasar el cursor, la leyenda muestra apertura, máximo, mínimo, cierre y
   volumen de la vela señalada.
3. Desplazar y ampliar para centrar el periodo de interés.

**Variantes**

- **Sin velas**: se muestra un aviso con las formas de obtenerlas (descarga o importación).
- **Sesión de experimentación activa**: el gráfico queda recortado a las velas ya consumidas para
  no revelar el futuro de la sesión (se ve en UC-19 y UC-21).

**Postcondiciones**: el usuario tiene localizado el escenario (soportes, rangos, tendencias) que
querrá automatizar o anotar.

#### UC-04 · Aplicar indicadores técnicos

- **Objetivo**: cuantificar el comportamiento del precio (tendencia, momentum, extremos) con
  series que luego puedan reutilizarse en las estrategias.
- **Actor**: Analista.
- **Precondiciones**: hay velas visibles.

**Flujo principal**

1. Abrir el panel de indicadores.
2. Activar un indicador (media simple, media exponencial, RSI, mínimo de N velas).
3. Fijar su periodo (entero ≥ 1) y su alias si se va a referenciar en reglas.
4. El sistema calcula la serie sobre las velas y la dibuja junto al precio con su leyenda.

**Variantes**

- **Periodo inválido**: se rechaza con aviso; no se calcula nada.
- **Periodo mayor que las velas disponibles**: la serie aún no tiene valores (calentamiento) y no se
  dibuja hasta que haya historial suficiente.
- **Mismo indicador, dos consumidores**: el valor calculado aquí es idéntico al que luego evalúa la
  estrategia (el usuario puede confiar en que lo que ve es lo que opera).

**Postcondiciones**: hay series nombradas disponibles para el gráfico, el editor de estrategias y
sus reglas.

#### UC-05 · Medir el volumen de un rango (perfil de volumen)

- **Objetivo**: ver dónde se concentró el volumen en un tramo de precio/tiempo (POC, área de valor)
  para localizar niveles relevantes.
- **Actor**: Analista.
- **Precondiciones**: hay velas visibles y volumen en ellas.

**Flujo principal**

1. Activar «Rango» en la toolbar de dibujo flotante sobre el gráfico.
2. Primer clic: marca el inicio del rango.
3. Segundo clic: marca el fin; aparece el histograma con POC, VAH y VAL sobre las velas.
4. Ajustar número de filas, porcentaje del área de valor, modo de reparto, ancho y lado; conmutar
   visibilidades.
5. El perfil queda en la lista del panel; desde ahí se borra.

**Variantes**

- **Clic fuera del gráfico o primer clic solo**: no se crea el perfil; Escape cancela el rango en
  curso.
- **Dos herramientas de dibujo a la vez**: solo una puede estar armada entre las cuatro de la
  toolbar (activar una desarma la anterior; Escape desarma la activa).
- **Cierre del panel / cambio de vista**: los perfiles de la sesión siguen en memoria mientras dure
  la sesión.

**Postcondiciones**: el usuario sabe en qué precios se acumuló el volumen y puede compararlo con sus
niveles de entrada/salida.

#### UC-06 · Anotar el gráfico con cajas y posiciones

- **Objetivo**: dejar marcas visuales (zonas de interés, rangos, recordatorios) sobre el precio
  mientras se analiza, y planificar entradas con cajas de posición (long/short) con sus niveles.
- **Actor**: Analista.
- **Precondiciones**: hay velas visibles.

**Flujo principal**

1. Activar «Caja» o «Posición» (long/short) en la toolbar de dibujo flotante sobre el gráfico.
2. Caja: dos clics —primero una esquina, después la contraria—; la caja queda dibujada.
   Posición: **un solo clic** fija la entrada; el stop queda en el extremo visible de las velas
   (mínimo en long, máximo en short) y el objetivo a ratio 1:1.
3. Clic sobre la caja para seleccionarla; en una posición, arrastrar sus tiradores de nivel
   (entrada/stop/objetivo) para afinarlos.
4. Cambiar estilo desde el panel: color y opacidad del interior y del contorno; para una posición
   el panel muestra además su **ratio riesgo/beneficio**.
5. Borrar con ✕ en la lista o con la tecla de borrado.

**Variantes**

- **Escape** cancela la caja o la posición en curso.
- **Tecla de borrado con el foco en un campo de formulario**: no actúa (no borra por accidente).
- **Caja seleccionada + Escape / clic fuera**: se deselecciona.
- **Nivel invertido al arrastrar** (stop del lado equivocado de la entrada): la geometría se
  recalcula; la regla 1:1 solo se aplica al crear.

**Postcondiciones**: las anotaciones acompañan al gráfico durante toda la sesión y las posiciones
dejan constancia de entrada, riesgo y objetivo.

### Bloque C — Diseño de estrategias

#### UC-07 · Crear una estrategia

- **Objetivo**: convertir una idea de trading en una definición ejecutable, reproducible y
  compartida por todos los experimentos.
- **Actor**: Analista.
- **Precondiciones**: ninguna (llega con una plantilla de partida).

**Flujo principal**

1. Abrir la sección de estrategias y pulsar «Nueva estrategia» (llega una plantilla precargada).
2. Poner nombre.
3. Declarar indicadores en tres grupos: de precio (media simple/exponencial, mínimo), osciladores
   (RSI) y constantes; cada uno con alias único.
4. Definir la regla de entrada como árbol de condiciones (Y / O / NO, y el nodo «primera vez desde
   que…» con ancla y confirmación) sobre los alias declarados.
5. Elegir ejecución a mercado o límite con expresión de precio (suma de productos de series; sin
   precios literales).
6. Activar opcionalmente take profit y stop loss como niveles por toque, con su propia ejecución.
7. Añadir disparadores por toque con su acción (entrar, añadir, reducir, salir) y su fracción.
8. Activar la salida por regla y, si aplica, el veto que bloquea entradas.
9. Previsualizar el resultado sobre el gráfico mientras se edita (UC-11).
10. Guardar: el sistema valida forma y semántica y la estrategia aparece como `nombre@versión`.

**Variantes**

- **Validación fallida** (alias no registrado, clases de series incompatibles, alias reservado o
  repetido, fracción fuera de (0, 1], nombre vacío): error en rojo dentro del formulario, **no se
  guarda nada** y el editor sigue abierto para corregir.
- **Sin cambios al guardar**: no se crea versión nueva.
- **Niveles invertidos** (take profit por debajo del stop loss o de la entrada): solo aviso; no
  impide guardar.

**Postcondiciones**: existe una versión identificable que los cuatro tipos de experimento pueden
usar sin volver a configurar nada.

#### UC-08 · Editar y versionar una estrategia

- **Objetivo**: refinar la definición sin perder la trazabilidad de los resultados anteriores.
- **Actor**: Analista.
- **Precondiciones**: existe al menos una estrategia (UC-07).

**Flujo principal**

1. Pulsar «Editar» en la fila de la estrategia; el editor se abre con su contenido.
2. Modificar indicadores, reglas, niveles o disparadores.
3. Guardar: se crea una versión nueva (`máximo + 1`) y **la anterior se conserva** en la lista.

**Variantes**

- **Deshacer**: paso a paso, mientras se edita.
- **Cancelar**: descarta el borrador sin tocar lo guardado.
- **Misma validación que UC-07** si el contenido queda inválido.

**Postcondiciones**: cada experimento guardado sigue apuntando exactamente a la versión que lo
produjo; el historial distingue qué versión rindió qué.

#### UC-09 · Eliminar una estrategia

- **Objetivo**: limpiar el catálogo de definiciones que ya no interesan.
- **Actor**: Analista.
- **Precondiciones**: existe la estrategia.

**Flujo principal**

1. Pulsar «Borrar» en su fila.
2. La definición desaparece de la lista y del selector de experimentos.

**Variantes**

- **Hay experimentos guardados**: no se tocan; conservan su registro de versión y huella.

**Postcondiciones**: el catálogo contiene solo estrategias vigentes.

#### UC-10 · Seleccionar la estrategia de los experimentos

- **Objetivo**: usar una única estrategia activa en todos los experimentos, sin repetir selección.
- **Actor**: Analista.
- **Precondiciones**: hay estrategias guardadas.

**Flujo principal**

1. Elegir la estrategia en el selector único de la sección de experimentos.
2. Los cuatro paneles (backtest, test-forward, optimización, replay) pasan a usarla y muestran
   siempre `nombre@versión`.

**Variantes**

- **Cambio de selector**: los formularios y resultados abiertos se asocian a la nueva estrategia.

**Postcondiciones**: todos los experimentos del ciclo parten de la misma definición.

#### UC-11 · Previsualizar la estrategia mientras se edita

- **Objetivo**: ver el efecto de la definición sobre el precio sin ejecutarla ni guardarla.
- **Actor**: Analista.
- **Precondiciones**: hay el editor abierto (UC-07/UC-08) y velas disponibles.

**Flujo principal**

1. Al abrir el editor, la vista de gráfico muestra la previsualización en lugar del gráfico normal.
2. Se ven las velas recientes, las líneas de los indicadores del borrador y los niveles evaluados en
   la última vela (entrada hipotética, take profit, stop loss, disparadores).
3. Una leyenda indica la ventana mostrada (número de velas y el indicador dominante); se puede
   ampliar y desplazar.
4. Cada cambio del borrador se refleja al instante.
5. Al cerrar el editor, se restaura el gráfico normal.

**Variantes**

- **Borrador a medio escribir o roto**: cada indicador/expresión degrada por separado con una nota;
  la previsualización nunca falla por completo.
- **Expresión no representable en el formulario**: se conserva el valor original con aviso, sin
  controles.
- **Cambiar el periodo de un indicador**: la ventana se re-encaja; el ampliado por el usuario se
  conserva mientras no cambie la ventana.
- **Cambio de pestaña mientras se edita**: el borrador sobrevive; al volver a la pestaña de gráfico
  sigue la previsualización.

**Postcondiciones**: el usuario corrige la estrategia sobre datos reales antes de gastar un
experimento en ella.

#### UC-12 · Recuperar el catálogo ante datos ilegibles

- **Objetivo**: que un fichero local dañado no impida usar la aplicación ni exija técnicas externas
  de recuperación.
- **Actor**: Analista (con el Almacenamiento del equipo como colaborador).
- **Precondiciones**: existe almacenamiento local de estrategias.

**Flujo principal**

1. Al iniciar, las entradas ilegibles se detectan y se omiten: la aplicación arranca igual.
2. Un aviso en el panel lateral informa del número de entradas afectadas.
3. El usuario pulsa «Reparar»: se retiran las entradas ilegibles.

**Variantes**

- **No queda ninguna entrada válida**: se restaura la estrategia de demostración.
- **Entrada puntual solicitada por su identificador**: ahí sí el error se comunica (quien pidió esa
  entrada necesita saber que no es legible).

**Postcondiciones**: el catálogo es usable siempre; el aviso desaparece tras reparar.

### Bloque D — Backtesting y experimentación

#### UC-13 · Ejecutar un backtest

- **Objetivo**: conocer cómo habría rendido la estrategia en un periodo histórico, con condiciones
  de coste y riesgo explícitas.
- **Actor**: Analista.
- **Precondiciones**: hay velas (UC-01/UC-02) y una estrategia seleccionada (UC-10).

**Flujo principal**

1. En la sección de experimentos, abrir el formulario de backtest.
2. Elegir instrumento, resolución temporal y periodo.
3. Fijar capital inicial, comisión, slippage, reglas de riesgo (fracción máxima de posición, reserva
   mínima) y, si procede, «cerrar posición al final».
4. Ejecutar: el sistema recorre el periodo vela a vela con el motor común — primero rellena las
   órdenes decididas antes, después evalúa la estrategia — y aplica costes.
5. Aparecen los resultados: métricas, curva de capital y lista de operaciones; la interfaz salta a
   la pestaña de resultados y la marca como nueva.
6. El experimento queda registrado (configuración + resultados + huella de la estrategia).

**Variantes**

- **Sin datos o sin estrategia**: aviso y no se ejecuta.
- **Configuración inválida** (periodo con fechas invertidas, capital no positivo): error que explica
  el motivo y no se ejecuta.
- **Repetir la misma configuración**: mismo resultado y misma identidad → no duplica entradas en el
  historial.
- **Límite de tamaño del periodo**: se avisa del máximo de velas por ejecución.

**Postcondiciones**: existe un experimento reproducible; la estrategia nunca ha visto datos
posteriores a la vela que está evaluando.

#### UC-14 · Analizar los resultados y ajustar la estrategia

- **Objetivo**: decidir si la estrategia merece seguir trabajándose y qué cambiar.
- **Actor**: Analista.
- **Precondiciones**: hay un backtest ejecutado (UC-13).

**Flujo principal**

1. Leer las métricas: beneficio neto, ROI, máximo drawdown, Sharpe, profit factor, tasa de
   aciertos, operación media, expectativa.
2. Revisar la curva de capital y el máximo drawdown para juzgar la estabilidad, no solo el total.
3. Revisar la lista de operaciones (entrada, salida, P&L, comisiones).
4. Volver al editor, ajustar reglas/parámetros (UC-08) y re-ejecutar (UC-13).

**Variantes**

- **Métrica no calculable** (pocos datos, capital plano): se muestra como no disponible en lugar de
  un número engañoso.

**Postcondiciones**: el usuario tiene un criterio fundado y una nueva versión de la estrategia.

#### UC-15 · Gestionar el historial de experimentos

- **Objetivo**: conservar y ordenar los experimentos ejecutados para poder retomarlos.
- **Actor**: Analista.
- **Precondiciones**: se han ejecutado experimentos.

**Flujo principal**

1. Abrir la pestaña de historial: cada fila muestra estrategia `nombre@versión`, instrumento,
   periodo, capital y métrica principal.
2. Seleccionar varias filas.
3. Eliminar la selección o vaciar el historial completo.
4. Elegir la métrica de ranking para ordenar la lista.

**Variantes**

- **Historial vacío**: se indica y se sugiere ejecutar un backtest.

**Postcondiciones**: el usuario sabe qué experimentos tiene y cuál es el mejor por la métrica que le
importa.

#### UC-16 · Comparar experimentos

- **Objetivo**: ver qué cambió entre variantes (estrategia, parámetros, periodo, costes, riesgo) y
  cuál rinde mejor.
- **Actor**: Analista.
- **Precondiciones**: hay al menos dos experimentos (UC-15).

**Flujo principal**

1. Seleccionar los experimentos a comparar.
2. Obtener una tabla con una fila por experimento y las **diferencias** de configuración resaltadas.
3. Ordenar por la métrica elegida para obtener el ranking.
4. Elegir la variante ganadora (o descartarla si las diferencias de fondo no la justifican).

**Variantes**

- **Solo uno seleccionado**: no hay comparación; se indica.

**Postcondiciones**: la decisión de qué experimento conservar es explícita y reproducible.

#### UC-17 · Optimizar parámetros por rejilla

- **Objetivo**: explorar sistemáticamente rangos de un parámetro para encontrar las combinaciones
  que mejor cumplen un objetivo.
- **Actor**: Analista.
- **Precondiciones**: la estrategia tiene periodos declarados y hay datos.

**Flujo principal**

1. Abrir el panel de optimización: los rangos (desde / hasta / paso) se generan de los periodos de
   la estrategia activa.
2. Ajustar los rangos y elegir la métrica a optimizar.
3. Revisar el número de combinaciones que se va a ejecutar.
4. Ejecutar: cada combinación produce un backtest completo.
5. Ver los resultados ordenados con las mejores y peores combinaciones.

**Variantes**

- **Rango inválido** (entero no positivo, desde > hasta): error por campo, sin ejecutar.
- **Rejilla demasiado grande**: se avisa **antes** de ejecutar y no se lanza hasta que se ajuste.

**Postcondiciones**: el usuario conoce la mejor combinación y cómo de sensible es a los parámetros.

#### UC-18 · Evaluar la robustez de la optimización

- **Objetivo**: detectar si el éxito depende de un ajuste suerte o de una zona estable de
  parámetros.
- **Actor**: Analista.
- **Precondiciones**: hay un resultado de optimización (UC-17).

**Flujo principal**

1. Pedir el informe de robustez sobre el resultado.
2. Leer: distribución de la métrica (mejor, peor, media, desviación), meseta de buenas
   combinaciones, porcentaje de combinaciones por encima de un umbral y sensibilidad de cada
   parámetro.
3. Decidir si el conjunto es robusto o si hay que rediseñar la estrategia (vuelta a UC-08).

**Variantes**

- **Métrica sin variación o sin combinaciones**: se informa y no se calcula el informe.

**Postcondiciones**: el usuario evita llevar al historial una optimización frágil.

### Bloque E — Reproducción e interacción

#### UC-19 · Reproducir el mercado como si ocurriera en tiempo real

- **Objetivo**: observar paso a paso _por qué_ la estrategia decide lo que decide, en lugar de
  mirar solo el resumen final.
- **Actor**: Analista.
- **Precondiciones**: hay velas y una estrategia seleccionada.

**Flujo principal**

1. Iniciar la sesión de reproducción.
2. Reproducir: las velas avanzan una a una en tiempo real (1× = un intervalo de vela por paso),
   con velocidades de 0.5× a 3600×.
3. Pausar, reanudar, avanzar paso a paso o reiniciar desde el principio.
4. Observar: decisiones y operaciones en el log, equity, efectivo, posición, órdenes en vuelo.
5. El gráfico muestra solo las velas consumidas (nunca las futuras).

**Variantes**

- **Sin datos o sin estrategia**: no se puede iniciar; se indica el motivo.
- **Sesión terminada**: se llega al final del periodo y el transporte se bloquea; «Reiniciar» vuelve
  al inicio con el mismo recorrido.

**Postcondiciones**: el comportamiento de la estrategia es explicable evento a evento.

#### UC-20 · Operar manualmente durante la reproducción

- **Objetivo**: intervenir a mano para probar hipótesis o complementar la estrategia.
- **Actor**: Analista.
- **Precondiciones**: hay una sesión de reproducción en marcha (UC-19).

**Flujo principal**

1. Pulsar comprar o vender indicando la fracción del capital.
2. El sistema calcula el tamaño con las mismas reglas de riesgo que la estrategia y envía la orden.
3. La orden se registra en el log y rellena en la siguiente vela (no en la que se decide).

**Variantes**

- **Solo una orden en vuelo**: mientras hay una pendiente, no se admiten más (señalado en el panel).
- **Sin posición abierta**: no se puede vender.

**Postcondiciones**: la sesión refleja decisiones humanas y automáticas sobre el mismo capital.

#### UC-21 · Evaluar la estrategia sin conocer el futuro (test-forward)

- **Objetivo**: poner a prueba la estrategia en un tramo con decisiones humanas y sin anticipar lo
  que va a pasar, como un ensayo en seco.
- **Actor**: Analista.
- **Precondiciones**: hay velas y una estrategia seleccionada con reglas de entrada/salida.

**Flujo principal**

1. Iniciar la sesión: se salta a un punto aleatorio del periodo y el sistema empieza a avanzar vela
   a vela.
2. Cuando se cumple la regla de entrada, la sesión se **pausa con una confirmación**: el usuario
   decide **Tomar** o **Descartar**.
3. Cuando se cumple la regla de salida, aparece la confirmación **Cerrar** o **Mantener**.
4. Take profit, stop loss y disparadores se ejecutan solos, sin confirmación.
5. Ajustar en caliente el take profit y el stop loss de la sesión (manual, automático o
   desactivado).
6. «Saltar» avanza hasta la siguiente confirmación; «Paso» avanza una vela; «Reiniciar» repite la
   sesión con el mismo recorrido.
7. Seguir progreso, cuentas y log de decisiones; la sesión termina al agotar las velas.

**Variantes**

- **Veto de la estrategia**: retira una orden de entrada ya aceptada.
- **La sesión no se guarda como experimento comparable**: contiene decisiones humanas, por lo que no
  se compara con backtests automáticos.

**Postcondiciones**: el usuario sabe si _él mismo_ ejecutando la estrategia llegaría a buen puerto,
y el gráfico nunca le ha enseñado el futuro del tramo.

### Bloque F — Espacio de trabajo

#### UC-22 · Gestionar el espacio de trabajo

- **Objetivo**: trabajar con varias tareas abiertas sin perder el estado de ninguna.
- **Actor**: Analista.
- **Precondiciones**: ninguna.

**Flujo principal**

1. Plegar o abrir las secciones del panel lateral (datos, experimentos, estrategias); la sección
   abierta se recuerda entre sesiones.
2. Cambiar de pestaña del área principal (gráfico, backtest, replay, test-forward, optimización,
   historial).
3. Al ejecutar un experimento, la interfaz salta a su pestaña y la marca con un indicador de
   resultados nuevos.
4. Volver a cualquier pestaña: los formularios, resultados y sesiones en curso siguen tal y como
   se dejaron.

**Variantes**

- **No se pudo recordar la sección abierta**: se usa la predeterminada sin molestar.

**Postcondiciones**: ninguna sesión ni borrador se pierde por navegar.

## 4. Diagrama de relación entre casos de uso

Leyenda: `──►` recorrido que encadena casos (el resultado de uno habilita el siguiente);
`-.-►` apoyo (un caso alimenta o asiste a otro); `==►` ciclo de iteración de valor.

```mermaid
flowchart TB
    User["Analista"]

    subgraph A["A · Datos de mercado"]
        UC01["UC-01 Obtener velas históricas"]
        UC02["UC-02 Importar fichero de velas"]
    end

    subgraph B["B · Análisis técnico"]
        UC03["UC-03 Inspeccionar el precio"]
        UC04["UC-04 Aplicar indicadores"]
        UC05["UC-05 Perfil de volumen de un rango"]
        UC06["UC-06 Anotar con cajas"]
    end

    subgraph C["C · Diseño de estrategias"]
        UC07["UC-07 Crear una estrategia"]
        UC08["UC-08 Editar y versionar"]
        UC09["UC-09 Eliminar una estrategia"]
        UC10["UC-10 Seleccionar la estrategia"]
        UC11["UC-11 Previsualizar al editar"]
        UC12["UC-12 Recuperar el catálogo"]
    end

    subgraph D["D · Backtesting y experimentación"]
        UC13["UC-13 Ejecutar un backtest"]
        UC14["UC-14 Analizar resultados y ajustar"]
        UC15["UC-15 Historial de experimentos"]
        UC16["UC-16 Comparar experimentos"]
        UC17["UC-17 Optimizar por rejilla"]
        UC18["UC-18 Evaluar robustez"]
    end

    subgraph E["E · Reproducción e interacción"]
        UC19["UC-19 Reproducir el mercado"]
        UC20["UC-20 Operar manualmente"]
        UC21["UC-21 Test-forward sin ver el futuro"]
    end

    subgraph F["F · Espacio de trabajo"]
        UC22["UC-22 Gestionar el espacio de trabajo"]
    end

    User --> A
    User --> B
    User --> C
    User --> D
    User --> E
    User --> F

    UC01 --> UC03
    UC02 --> UC03
    UC03 --> UC07
    UC04 -.-> UC07
    UC05 -.-> UC07
    UC06 -.-> UC07
    UC07 --> UC10
    UC11 -.-> UC07
    UC12 -.-> UC07
    UC10 --> UC13
    UC10 --> UC17
    UC10 --> UC19
    UC10 --> UC21
    UC13 --> UC14
    UC14 --> UC15
    UC15 --> UC16
    UC17 --> UC18
    UC13 --> UC19
    UC19 --> UC20
    UC14 == "ajusta la estrategia" ==> UC08
    UC08 == "re-ejecuta" ==> UC13
    UC09 -.-> UC10
    UC22 -.-> UC13
    UC22 -.-> UC19
```

Recorridos principales que resume el diagrama:

1. **Ciclo de obtención y análisis**: UC-01/UC-02 → UC-03 → UC-04/UC-05/UC-06 → UC-07.
2. **Ciclo de experimentación** (el corazón del producto): UC-07/UC-08 → UC-10 → UC-13 → UC-14 →
   UC-08, iterando hasta que los resultados satisfacen.
3. **Ciclo de validación**: UC-13 → UC-15 → UC-16 y UC-17 → UC-18, alimentando de vuelta a UC-08.
4. **Ciclo de investigación**: UC-13 → UC-19 → UC-20 y UC-21, para explicar y ensayar el
   comportamiento observado.
5. **Soporte transversal**: UC-11 acompaña a UC-07/UC-08; UC-12 y UC-22 sostienen la continuidad
   del trabajo.

## 5. Trazabilidad con la arquitectura

| Casos de uso               | Subsistema de [`architecture.md`](./architecture.md)                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| UC-01, UC-02               | Market Data (§2)                                                                                                                    |
| UC-03, UC-04, UC-05, UC-06 | Market Analysis (§3) — Charting e Indicator Engine                                                                                  |
| UC-07 … UC-12              | Strategy Design (§4)                                                                                                                |
| UC-13, UC-14               | Experimentation Engine (§7A) + Results & Analytics (§9)                                                                             |
| UC-15, UC-16               | Results & Analytics (§9) — comparación y `Experiment`                                                                               |
| UC-17, UC-18               | Experimentation Engine (§7) — optimización y robustez (§13)                                                                         |
| UC-19, UC-20               | Experimentation Engine (§7B) — Historical Replay                                                                                    |
| UC-21                      | Experimentation Engine (§7C) — test-forward                                                                                         |
| UC-22                      | Application Layer (§11) — coordinación y UI                                                                                         |
| Transversal                | Execution & Simulation (§6), Trading Engine (§5), Portfolio & Risk (§8), decisiones §12 (tiempo, anti look-ahead, reproducibilidad) |
