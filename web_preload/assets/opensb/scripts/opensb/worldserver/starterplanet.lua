-- SpaceBound: Cidade do Planeta Inicial + Central de Teleporte (SpawnPlanet) + Acampamento de Soldados Galácticos com Ronda!
local module = {}
modules.starterplanet = module

local checkTimer = 0

function module.init()
  checkTimer = 1.2
end

local function findSurfaceY(x, startY)
  local y = math.floor(startY) + 18
  local minY = math.floor(startY) - 24
  while y >= minY do
    if world.material({ x, y }, "foreground") then
      return y
    end
    y = y - 1
  end
  return math.floor(startY) - 2
end

local function clearColumn(x, yMin, yMax)
  for y = yMin, yMax do
    world.damageTiles({ { x, y } }, "foreground", { x, y }, "blockish", 99999, 0)
  end
end

local function setMat(x, y, layer, mat)
  if world.material({ x, y }, layer) then
    world.damageTiles({ { x, y } }, layer, { x, y }, "blockish", 99999, 0)
  end
  world.placeMaterial({ x, y }, layer, mat, nil, true)
end

local function buildStarterCity(spawnPos)
  local sx = math.floor(spawnPos[1])
  local sy = math.floor(spawnPos[2])

  -- Posiciona a Cidade a uma curta caminhada à direita do ponto de chegada (+26 blocos)
  local cityX = sx + 26
  local groundY = findSurfaceY(cityX, sy)

  -- Coloca um poste de sinalização perto do spawn indicando o caminho para a Cidade!
  local signY = findSurfaceY(sx + 6, sy)
  world.placeObject("peacekeeperlamppost", { sx + 6, signY + 1 }, 1)

  -- 1. Nivela platô urbano de 52 blocos (cityX - 18 até cityX + 34) + fundação sólida até o terreno
  for x = cityX - 18, cityX + 34 do
    -- Limpa árvores/terra acima do piso
    clearColumn(x, groundY + 1, groundY + 14)
    -- Piso superior metálico/urbano
    setMat(x, groundY, "foreground", "outpost")
    setMat(x, groundY - 1, "foreground", "concrete")
    setMat(x, groundY - 2, "foreground", "concrete")
    -- Estende fundação até encostar no terreno natural (sem flutuar!)
    for d = 3, 12 do
      if not world.material({ x, groundY - d }, "foreground") then
        world.placeMaterial({ x, groundY - d }, "foreground", "concrete", nil, true)
      else
        break
      end
    end
  end

  -- 2. CASA CIVIL DA CIDADE (cityX - 14 até cityX - 4, com dungeonId cívico para sistema de roubo da Polícia!)
  for x = cityX - 14, cityX - 4 do
    for y = groundY + 1, groundY + 6 do
      setMat(x, y, "background", (y <= groundY + 2) and "outpostwall1" or "outpostwall2")
    end
    setMat(x, groundY + 7, "foreground", "outpost")
  end
  -- Parede esquerda fechada + parede direita com espaço para porta (3 blocos livres)
  for y = groundY + 1, groundY + 6 do
    setMat(cityX - 14, y, "foreground", "outpostwall1")
  end
  for y = groundY + 6, groundY + 6 do
    setMat(cityX - 4, y, "foreground", "outpostwall1")
  end
  world.placeObject("peacekeeperdoor", { cityX - 4, groundY + 1 }, 1)
  world.placeObject("outpostbed", { cityX - 12, groundY + 1 }, 1)
  world.placeObject("outpostconsole", { cityX - 8, groundY + 1 }, 1)
  world.placeObject("outpostcargocrate", { cityX - 6, groundY + 1 }, 1)
  world.placeObject("outpostceilinglight", { cityX - 9, groundY + 6 }, 1)
  -- Marca a casa como zona habitada (roubar blocos/móveis dela perto dos cidadãos aciona a Polícia da Federação!)
  world.setDungeonId({ cityX - 14, groundY, cityX - 4, groundY + 7 }, 10)

  -- 3. PRAÇA CENTRAL DA CIDADE + CENTRAL DE TELEPORTE PARA SPAWNPLANET!
  world.placeObject("peacekeeperlamppost", { cityX - 2, groundY + 1 }, 1)
  local tpPlaced = world.placeObject("tradepostteleporter", { cityX + 3, groundY + 1 }, 1)
  world.placeObject("peacekeeperlamppost", { cityX + 7, groundY + 1 }, 1)
  world.placeObject("peacekeepervendingmachine", { cityX + 9, groundY + 1 }, 1)
  sb.logInfo("[SpaceBound StarterCity] Central de Teleporte posicionada em (%s, %s) ok=%s", tostring(cityX + 3), tostring(groundY + 1), tostring(tpPlaced))

  -- 4. ACAMPAMENTO DOS SOLDADOS GALÁCTICOS (cityX + 12 até cityX + 33)
  -- Barricada de entrada esquerda + refletor militar
  world.placeObject("sandbags", { cityX + 12, groundY + 1 }, 1)
  world.placeObject("floodlights", { cityX + 14, groundY + 1 }, 1)

  -- Posto de Comando / Bunker Aberto da Federação Galáctica (cityX + 16 até cityX + 25)
  for x = cityX + 16, cityX + 25 do
    for y = groundY + 1, groundY + 6 do
      setMat(x, y, "background", "outpostwall2")
    end
    setMat(x, groundY + 7, "foreground", "lunarbaseblock")
  end
  for y = groundY + 1, groundY + 6 do
    setMat(cityX + 16, y, "background", "outpostsupport")
    setMat(cityX + 25, y, "background", "outpostsupport")
  end
  world.placeObject("peacekeeperemblem", { cityX + 20, groundY + 5 }, 1)
  world.placeObject("peacekeeperdesk", { cityX + 18, groundY + 1 }, 1)
  world.placeObject("peacekeepercomputer", { cityX + 21, groundY + 1 }, 1)
  world.placeObject("bunkercrate", { cityX + 23, groundY + 1 }, 1)
  world.placeObject("outpostceilinglight", { cityX + 20, groundY + 6 }, 1)

  -- Tenda militar + fogueira + bandeira + barricada direita do acampamento!
  world.placeObject("apextent", { cityX + 27, groundY + 1 }, 1)
  world.placeObject("campfire", { cityX + 30, groundY + 1 }, 1)
  world.placeObject("flaghuman", { cityX + 31, groundY + 1 }, 1)
  world.placeObject("sandbags", { cityX + 33, groundY + 1 }, -1)
  world.placeObject("peacekeeperlamppost", { cityX + 32, groundY + 1 }, 1)

  -- 5. Cidadãos da Cidade (inocentes)
  world.spawnNpc({ cityX - 7, groundY + 2 }, "human", "villager", 1)
  world.spawnNpc({ cityX + 1, groundY + 2 }, "avian", "villager", 1)

  -- 6. 4 SOLDADOS GALÁCTICOS (2 de guarda/ronda no Acampamento + 2 fazendo ronda ampla pela Cidade e arredores!)
  local patrols = {
    { x = cityX - 5,  center = cityX - 2,  radius = 18, name = "Soldado Galactico (Ronda Oeste)" },
    { x = cityX + 5,  center = cityX + 6,  radius = 16, name = "Soldado Galactico (Ronda Praca)" },
    { x = cityX + 17, center = cityX + 21, radius = 12, name = "Soldado Galactico (Acampamento)" },
    { x = cityX + 28, center = cityX + 26, radius = 16, name = "Soldado Galactico (Ronda Leste)" }
  }
  for i, pt in ipairs(patrols) do
    world.spawnNpc({ pt.x, groundY + 2 }, "human", "federationpatrol", 2, 8100 + i, {
      identity = { name = pt.name, gender = (i % 2 == 0) and "female" or "male" },
      scriptConfig = {
        patrolCenterX = pt.center,
        patrolRadius = pt.radius
      }
    })
  end

  world.setProperty("spacebound_city_built", true)
  world.setProperty("spacebound_city_x", cityX)
  world.setProperty("spacebound_city_y", groundY)
  sb.logInfo("[SpaceBound StarterCity] Cidade + Central de Teleporte + Acampamento Galactico (4 Soldados em Ronda) construidos em (%s, %s)!", tostring(cityX), tostring(groundY))
end

function module.update(dt)
  if not world.getProperty("spacebound_starter_planet") then
    return
  end
  if world.getProperty("spacebound_city_built") then
    return
  end

  checkTimer = checkTimer - (dt or 0.016)
  if checkTimer > 0 then
    return
  end
  checkTimer = 1.0

  local players = world.players()
  if players and #players > 0 then
    local ppos = world.entityPosition(players[1])
    if ppos then
      buildStarterCity(ppos)
    end
  end
end
