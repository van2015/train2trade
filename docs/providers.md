Estudio comparativo: APIs financieras gratuitas para Train2Trade
Actualizado a 1 de diciembre de 2026 · Enfoque técnico: datos históricos, intradía, tiempo real, derivados y uso algorítmico.

Con los requisitos que has definido, hay una conclusión importante:

No existe una API gratuita que cubra satisfactoriamente todos esos mercados, todas las granularidades y todos los usos, incluyendo redistribución comercial y trading real.

Sin embargo, sí podemos construir una infraestructura bastante completa sin pagar por las APIs, combinando proveedores especializados.

Voy a valorar los proveedores desde la perspectiva de ingeniería de datos y no solamente por su popularidad.

1. Resumen ejecutivo
   Esta sería mi clasificación inicial:
   Proveedor Especialidad Interés para Train2Trade
   Binance Cripto spot y derivados Excelente
   Bybit Cripto spot y derivados Excelente
   CoinGecko Agregación cripto y DEX Excelente
   CoinMarketCap Agregación cripto Muy alto
   Twelve Data Multiactivo Muy alto
   Alpha Vantage Multiactivo e históricos Alto
   Alpaca Acciones USA Alto
   Stooq Históricos de mercados Alto
   Financial Modeling Prep Fundamentales y EOD Alto
   Kraken Cripto spot y derivados Alto
   Finnhub Datos bursátiles y fundamentales Medio
   CME Group Futuros tradicionales Limitado

Hay una distinción fundamental que aplicaré durante todo el estudio:

- Gratis: puedes acceder a los datos sin pagar.
- Gratuito para uso personal: puedes investigar, desarrollar y hacer pruebas.
- Gratuito para uso comercial: puedes utilizar los datos en un producto comercial bajo ciertas condiciones.
- Gratuito para redistribución: puedes mostrar o retransmitir los datos a terceros. Es una autorización diferente y mucho más restrictiva.
  No debemos confundir estos cuatro conceptos.

2. Comparativa detallada de proveedores
   A. Criptomonedas y derivados
1. Binance API

Binance Developer API
Prioridad máxima
Datos directos del mercado y del exchange

Es una de las mejores opciones para obtener datos de mercado sin intermediarios.
Característica Disponibilidad
Spot Sí
Futuros USD-M Sí
Futuros COIN-M Sí
Perpetuals Sí
Opciones Sí, API específica
Tick/trades Sí
Order book Sí
OHLCV Sí
WebSocket Sí
Datos históricos Sí
API key para datos públicos No

Endpoints relevantes
Endpoint Información
GET /api/v3/klines Velas spot
GET /api/v3/aggTrades Trades agregados
GET /api/v3/depth Order book
GET /fapi/v1/klines Velas futuros USD-M
GET /fapi/v1/fundingRate Funding histórico
GET /fapi/v1/openInterest Open interest
GET /fapi/v1/ticker/bookTicker Mejor bid/ask
WebSocket @kline Velas en directo
WebSocket @depth Actualizaciones del libro

Límites e históricos

- Acceso público sin coste.
- Límites basados en pesos de petición y dirección IP.
- Máximo habitual de 1.500 velas por petición en determinadas APIs de futuros.
- Los datos de open interest histórico tienen restricciones temporales específicas; por ejemplo, determinados endpoints ofrecen únicamente los últimos 30 días.
- Los históricos de velas permiten paginación para recuperar periodos extensos.
  Documentación: Spot API · Futures API.

Binance Developer Docs+1

Valoración: excelente para alimentar un motor de simulación, especialmente si quieres reproducir las condiciones de mercado de un exchange concreto. 2. Bybit API

Bybit V5 API
Prioridad máxima
Alternativa directa a Binance

Su API V5 unifica buena parte de sus productos.
Característica Disponibilidad
Spot Sí
USDT Perpetual Sí
USDC Perpetual Sí
Inverse Perpetual Sí
Futuros con vencimiento Sí
Opciones Sí
Trades Sí
Order book Sí
OHLCV Sí
WebSocket Sí

Endpoints interesantes
Endpoint Información
/v5/market/kline Velas históricas
/v5/market/mark-price-kline Velas del mark price
/v5/market/index-price-kline Velas del índice
/v5/market/orderbook Libro de órdenes
/v5/market/tickers Cotizaciones
/v5/market/recent-trade Trades recientes
/v5/market/funding/history Funding histórico
/v5/market/open-interest Open interest

La API de velas permite intervalos desde 1 minuto hasta mensual y hasta 1.000 registros por petición. Los tickers incluyen información como mark price, funding rate y open interest.

Documentación: Bybit V5 API · Market endpoints.

Bybit API Documentation+2

Valoración: muy buena alternativa a Binance y especialmente útil para contrastar liquidez, precios y funding entre exchanges. 3. Kraken API

Kraken REST / WebSocket API

Tercer proveedor de mercado

- Spot y derivados mediante interfaces diferenciadas.
- REST y WebSocket.
- Trades, OHLC, order book y ticker.
- Datos públicos sin autenticación en numerosos endpoints.
- Históricos de mercado sujetos a las limitaciones de cada endpoint.
  Documentación: Kraken API.

Valoración: interesante para disponer de una tercera fuente independiente y evitar depender exclusivamente de Binance. 4. CoinGecko API

CoinGecko Demo API
Prioridad máxima
Agregación de mercado

Característica Plan gratuito
Peticiones mensuales 10.000
Peticiones/minuto 100
REST Sí
WebSocket No
Precios agregados Sí
Market cap Sí
Volumen Sí
Datos DEX Sí, según endpoint
Derivatives markets Sí
Históricos Sí, con restricciones

Endpoints relevantes

- /coins/markets: listado de activos.
- /coins/{id}/market_chart: históricos de precios y volumen.
- /coins/{id}/ohlc: OHLC.
- /exchanges: exchanges.
- /derivatives: mercados de derivados.
- /derivatives/exchanges: exchanges de derivados.
- /onchain: datos de mercados DEX mediante GeckoTerminal.
  Documentación: Documentación · Planes.

CoinGecko API+2

Valoración: una buena fuente para obtener información agregada y descubrir activos, pero no sustituye los datos de ejecución de un exchange. 5. CoinMarketCap API

CoinMarketCap Basic
Interesante para productos
Agregación, rankings e históricos

Característica Plan gratuito
Créditos mensuales 15.000
Peticiones/minuto 50
Endpoints 65 en Basic
Actualización Ciclo de 60 segundos
Datos históricos Sí, limitados
Datos DEX Algunos endpoints
WebSocket No

Endpoints:

- /v1/cryptocurrency/listings/latest
- /v2/cryptocurrency/quotes/latest
- /v1/cryptocurrency/map
- /v1/cryptocurrency/ohlcv/historical
- /v1/global-metrics/quotes/latest
- /v1/exchange/market-pairs/latest
  El plan Basic contempla un año de histórico diario y un mes de datos intradía según su comparativa de planes.

Una particularidad importante: su plan gratuito Basic contempla derechos de uso comercial bajo determinadas condiciones, pero no permite vender o redistribuir los datos como producto independiente.

Documentación: API Docs · FAQ.

CoinMarketCap+2

B. Acciones, índices, Forex y materias primas 6. Twelve Data
Mi favorita como API multipropósito

Basic — gratuito

REST + WebSocket de prueba

Característica Basic
Créditos/minuto 8
Créditos/día 800
WebSocket 8 créditos de prueba
Mercados 3
Acciones USA Tiempo real
Forex Tiempo real
Cripto Tiempo real
Commodities No incluido como cobertura general gratuita
Índices Cobertura limitada
Futuros tradicionales No cobertura gratuita general

Endpoints
Endpoint Función
/time_series Histórico OHLCV
/quote Cotización
/price Último precio
/exchange Información de mercados
/symbol_search Búsqueda de instrumentos
/stocks Información de acciones
/forex_pairs Pares Forex
/cryptocurrencies Criptomonedas
/commodities Materias primas, según plan
/technical_indicators Indicadores técnicos

La API permite trabajar con múltiples símbolos mediante peticiones batch, aunque los créditos se consumen según el número de símbolos y el peso de cada endpoint.

Limitación muy importante de licencia: el plan Basic es exclusivamente para uso interno no visible. No permite mostrar los datos a usuarios de una aplicación ni distribuirlos públicamente.

Además, sus planes gratuitos no ofrecen una cobertura global completa.

Documentación: Documentación · Planes personales.

Twelve Data+1

7. Alpha Vantage
   Muy interesante para backtesting

Free API

Cobertura amplia de instrumentos

Característica Disponibilidad
Peticiones diarias 25
Acciones Sí
ETF Sí
Índices Sí, endpoints específicos
Forex Sí
Cripto Sí
Commodities Sí
Futuros tradicionales No cobertura general de contratos
WebSocket No en el plan estándar gratuito
Histórico Según instrumento y endpoint

Endpoints representativos:
Endpoint Función
TIME_SERIES_INTRADAY Velas intradía
TIME_SERIES_DAILY Histórico diario
GLOBAL_QUOTE Cotización
FX_INTRADAY Forex intradía
CURRENCY_EXCHANGE_RATE Conversión de divisas
DIGITAL_CURRENCY_DAILY Histórico cripto
WTI Petróleo WTI
BRENT Petróleo Brent
NATURAL_GAS Gas natural
COPPER Cobre
WHEAT Trigo

Sus APIs de acciones incluyen históricos de más de 25 años en determinados endpoints, aunque no todos los datos están disponibles gratuitamente.

La limitación principal es que los datos estadounidenses en tiempo real y con retraso de 15 minutos requieren planes premium. La cuota estándar gratuita es de 25 peticiones diarias.

Documentación: API Documentation · Límites y soporte.

Alpha Vantage+2

Valoración: probablemente la API que mejor complementa a los exchanges cripto cuando necesitas investigar diferentes clases de activos. 8. Alpaca Markets
Muy buena para acciones USA

Market Data Basic

Datos de acciones y trading paper

Característica Plan gratuito
Acciones USA Sí
ETF USA Sí
Datos en tiempo real IEX
WebSocket 30 símbolos
Históricos Desde 2016
Límite histórico API 200 peticiones/minuto
Últimos 15 minutos Restricción en histórico
Opciones Feed indicativo
Crypto Sí, mediante API de datos específica
Futuros tradicionales No

Endpoints

- /v2/stocks/{symbol}/bars
- /v2/stocks/{symbol}/trades
- /v2/stocks/{symbol}/quotes
- /v2/stocks/{symbol}/snapshot
- /v1beta3/crypto/us/latest/quotes
- /v1beta3/crypto/us/latest/bars
  El feed gratuito de acciones utiliza IEX, no todos los mercados estadounidenses consolidados. Es una diferencia importante si pretendes hacer backtesting con precios de mercado completos.

Documentación: Alpaca API · Market Data Plans.

Alpaca US+1

9. Financial Modeling Prep

Basic

Fundamentales y datos EOD

Característica Plan gratuito
Peticiones/día 250
Ancho de banda 500 MB / 30 días
Histórico Hasta 5 años, según endpoint
Acciones USA, acceso limitado
Datos intradía No
Tiempo real No
Forex y cripto Principalmente planes de pago
Uso Personal

Endpoints interesantes:

- /stable/historical-price-eod/full
- /stable/profile
- /stable/income-statement
- /stable/balance-sheet-statement
- /stable/key-metrics
- /stable/ratios
  Ojo: no todos los endpoints están incluidos en Basic. Además, mostrar o redistribuir sus datos requiere un acuerdo de licencia específico.

Documentación: FMP Docs · Pricing.

FMP+2

10. Stooq
    Interesante para históricos gratuitos
    Stooq es diferente de los anteriores: ofrece descargas de datos históricos, especialmente mediante CSV.

- Acciones.
- Índices.
- Forex.
- Futuros.
- Algunos mercados internacionales.
- Datos históricos diarios y otras series según instrumento.
  Ejemplo de descarga:
  https://stooq.com/q/d/l/?s=eurusd&i=d

Parámetros habituales:

- s: símbolo.
- i: intervalo (d, w, m).
  No es una API oficial con SLA, cuotas y garantías de disponibilidad comparables a las anteriores. Tampoco asumiría que permite redistribuir los datos.

Web: Stooq.

Valoración: buena fuente complementaria para investigar y recuperar históricos EOD, no para alimentar una simulación intradía. 11. Finnhub

Free

Datos bursátiles y fundamentales

Su plan gratuito tradicional ofrece 60 llamadas/minuto, sujeto a las restricciones de los endpoints y las condiciones actuales.

Endpoints relevantes:
Endpoint Función
/quote Cotización
/stock/candle Velas
/stock/symbol Símbolos
/stock/profile2 Perfil de empresa
/stock/metric Métricas
/forex/symbol Pares Forex
/crypto/symbol Pares cripto
/news Noticias

Incluye datos de acciones, fundamentales, noticias y diferentes clases de activos, pero el acceso gratuito no debe interpretarse como acceso gratuito a todos los feeds y mercados.

Web: Finnhub · Documentación.

C. Futuros tradicionales y commodities
Este es el segmento más problemático de tu selección.

Los futuros de mercados como CME, CBOT, NYMEX y COMEX tienen un modelo de licencias distinto al de los exchanges cripto.

CME Group
Cobertura gratuita limitada
Futuros de índices, divisas, materias primas, tipos de interés y cripto

CME ofrece cotizaciones públicas retrasadas al menos 10 minutos en su web:

- Índices: S&P 500, Nasdaq, Russell, Dow Jones.
- FX: futuros de divisas.
- Energía: petróleo, gas natural.
- Metales: oro, plata, cobre.
- Agricultura: trigo, maíz, soja.
- Tipos de interés.
- Futuros de Bitcoin y Ether.
  Sin embargo, hay que distinguir entre:

1. Consultar sus cotizaciones públicas retrasadas.
2. Obtener un feed programático.
3. Descargar históricos.
4. Redistribuir los datos.
   No son equivalentes. Su API y servicios de datos profesionales están sujetos a condiciones comerciales y licencias.

Referencias: Delayed Quotes · Catálogo de datos.

CME Group+3

Mi conclusión para futuros tradicionales: utilizaría Alpha Vantage para determinados commodities de referencia, Stooq para históricos disponibles y CME para contrastar contratos y precios retrasados. No consideraría ninguna de esas opciones un sustituto de un feed profesional de futuros.

3. Matriz de cobertura real por mercado
   Esta matriz es más útil para tomar decisiones arquitectónicas que una simple lista de proveedores.

Cobertura gratuita aproximada. No significa que todas las granularidades o endpoints estén disponibles en el plan gratuito.
Proveedor Cripto spot Cripto derivados Acciones Índices Forex Commodities Futuros tradicionales
Binance Sí Sí — — — — —
Bybit Sí Sí — — — — —
Kraken Sí Sí — — — — —
CoinGecko Sí Parcial RWA RWA — RWA —
CoinMarketCap Sí Parcial — — — — —
Twelve Data Sí — Sí Limitado Sí Limitado —
Alpha Vantage Sí — Sí Sí Sí Sí —
Alpaca Sí — USA — — — —
FMP Limitado — USA Limitado Limitado Limitado —
Stooq — — Sí Sí Sí Parcial Sí
CME — — — Sí Sí Sí Sí

Una aclaración sobre los derivados cripto: CoinGecko ofrece información agregada de mercados de derivados, pero no proporciona el mismo detalle de ejecución que las APIs de Binance, Bybit o Kraken.

4. Comparativa de granularidad
   Aquí es donde conviene separar las necesidades de Train2Trade.
   Proveedor Tick/trades Bid/ask Order book 1m 5m 15m 1h 1d
   Binance Sí Sí Sí Sí Sí Sí Sí Sí
   Bybit Sí Sí Sí Sí Sí Sí Sí Sí
   Kraken Sí Sí Sí Sí Sí Sí Sí Sí
   CoinGecko No No No Según endpoint Según endpoint Según endpoint Sí Sí
   CoinMarketCap No No No Limitado Limitado Limitado Sí Sí
   Twelve Data Según mercado Según mercado No Sí Sí Sí Sí Sí
   Alpha Vantage Limitado No No Según plan Según plan Según plan Sí Sí
   Alpaca Sí Sí No Sí Sí Sí Sí Sí
   FMP No No No No No No No Sí
   Stooq No No No No No No No Sí

En los proveedores agregados y multipropósito, la granularidad exacta depende del activo, endpoint y plan. En particular, no se debe interpretar un endpoint histórico como un feed tick a tick.
Una distinción que considero esencial
Para un sistema de trading hay tres tipos de datos diferentes:

- Market price: precio de mercado o último precio negociado.
- Mark/index price: precio de referencia calculado por el exchange.
- Executable price: precio realmente disponible para comprar o vender, teniendo en cuenta bid/ask y profundidad.
  Por ejemplo, utilizar el cierre de una vela de Binance como precio de ejecución de una operación puede producir resultados de backtesting demasiado optimistas.

Para derivados también necesitas:

- Funding rate.
- Open interest.
- Mark price.
- Index price.
- Liquidation data, cuando esté disponible.
- Contrato, multiplicador y moneda de liquidación.

5. Licencias y restricciones de uso
   Esta parte merece especial atención porque has seleccionado todos los usos: investigación, backtesting, simulación, trading real y alimentar una plataforma para usuarios.
   Proveedor Uso personal Uso comercial Mostrar a usuarios Redistribución
   Binance Según términos Según términos Requiere revisar licencia Restringida
   Bybit Según términos Según términos Requiere revisar licencia Restringida
   Kraken Según términos Según términos Requiere revisar licencia Restringida
   CoinGecko Demo Sí, con condiciones No asumirlo No asumirlo No asumirlo
   CoinMarketCap Basic Sí Sí, con condiciones Sí, con condiciones No como feed independiente
   Twelve Data Basic Sí No No No
   Alpha Vantage Sí Revisar términos Revisar licencia Revisar licencia
   Alpaca Basic Uso personal/no comercial Restricciones Requiere autorización Restricciones
   FMP Basic Sí, individual No Requiere acuerdo Requiere acuerdo
   Stooq Según condiciones No asumirlo No asumirlo No asumirlo
   CME Según licencia Según licencia Según licencia Según licencia
