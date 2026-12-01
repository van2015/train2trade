1. el scroll en el area de la lista de precios (e indicadores como el rsi) de la derecha debe funcionar como zoom vertical, tal como funciona el drag en esa area, actualmente funciona como un zoom horizontal
2. linea punteada para resaltar el precio actual (ultima vela cargada)
3. usar indexdb para guardar datos de precios
4. selector de timeframe independiente (1 , 5 , 15 min ; 1 , 4 H , 1D, 1W, 1M), por defecto 4H , el cambio de timeframe recupera del repositorio, si no existe el rango de fechas de precios transforma de temporalidad inferior a la seleccionada y guarda, si no existe en el repositorio se lee del proveedor
5. Aumento de proveedores y activos, el usuario elegirá el proveedor, luego el activo
6. efecto incomodo al recuperar/ pintar la ultima vela , el chart se reajusta, evitemos el reajuste automatico
