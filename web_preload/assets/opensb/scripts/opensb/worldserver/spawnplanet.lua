local module = {}
modules.spawnplanet = module

local checkTimer = 0
local outpostPromise = nil

function module.init()
  checkTimer = 1.0
  outpostPromise = nil
end

local function spawnSpawnPlanetEntities(pos)
  -- 1. Vendedor de Naves (Capitão Marcos) - salão principal à esquerda do teleporte
  if not world.getProperty("spacebound_shipdealer_spawned") then
    local spawnPos = { pos[1] - 3.5, pos[2] + 2.0 }
    local id = world.spawnNpc(spawnPos, "human", "shipdealer", 1, 4242, {
      scriptConfig = { uniqueId = "spacebound_shipdealer" },
      identity = { name = "Capitão Marcos (Naves)", gender = "male" }
    })
    if id then
      world.setProperty("spacebound_shipdealer_spawned", true)
      sb.logInfo("[SpaceBound] Vendedor de Naves spawnado em SpawnPlanet id=%s", tostring(id))
    end
  end

  -- 2. Máquina de Realidade Virtual - posicionada em destaque na frente da janela panorâmica (zero sobreposição!)
  if not world.getProperty("spacebound_vrsimulator_spawned") then
    local placed = false
    local baseDId = world.dungeonId({ math.floor(pos[1]), math.floor(pos[2]) })
    local dIds = { 0, 65524 }
    if baseDId and baseDId ~= 0 and baseDId ~= 65524 then
      table.insert(dIds, baseDId)
    end
    for _, did in ipairs(dIds) do
      world.setTileProtection(did, false)
    end

    -- Prioriza o espaço aberto e iluminado diante da grande janela do espaço (-11..-15), bem visível ao entrar!
    local offsets = { -11, -12, -13, -10, -14, -15, -16, 13, 14, 15, -4, -3 }
    for _, dx in ipairs(offsets) do
      local tx = math.floor(pos[1] + dx)
      local ty = math.floor(pos[2])
      for dy = -8, 4 do
        if world.placeObject("vrsimulator", { tx, ty + dy }, 1) then
          placed = true
          world.setProperty("spacebound_vrsimulator_spawned", true)
          sb.logInfo("[SpaceBound] Maquina VR posicionada em SpawnPlanet (%s, %s)", tostring(tx), tostring(ty + dy))
          break
        end
      end
      if placed then break end
    end

    for _, did in ipairs(dIds) do
      world.setTileProtection(did, true)
    end

    if not placed then
      sb.logWarn("[SpaceBound] Nao foi possivel posicionar Maquina VR perto de (%s, %s)", tostring(pos[1]), tostring(pos[2]))
    end
  end

  -- 3. Corretor de Seguros (Seguro de Naves) - ala esquerda do salão, separado da Máquina VR
  if not world.getProperty("spacebound_shipinsurer_spawned") then
    local spawnPos = { pos[1] - 19.0, pos[2] + 2.0 }
    local id = world.spawnNpc(spawnPos, "human", "shipinsurer", 1, 4343, {
      scriptConfig = { uniqueId = "spacebound_shipinsurer" },
      identity = { name = "Corretor de Seguros", gender = "female" }
    })
    if id then
      world.setProperty("spacebound_shipinsurer_spawned", true)
      sb.logInfo("[SpaceBound] NPC Seguro de Naves spawnado em SpawnPlanet id=%s", tostring(id))
    end
  end

  -- 4. Agente Estelar (Viagem Rápida para 5 planetas do Sistema Solar) - logo à direita da Loja de Teleportes
  if not world.getProperty("spacebound_travelagent_spawned") then
    local spawnPos = { pos[1] + 10.5, pos[2] + 2.0 }
    local id = world.spawnNpc(spawnPos, "human", "travelagent", 1, 4444, {
      scriptConfig = { uniqueId = "spacebound_travelagent" },
      identity = { name = "Agente Estelar (Viagem Rápida)", gender = "female" }
    })
    if id then
      world.setProperty("spacebound_travelagent_spawned", true)
      sb.logInfo("[SpaceBound] NPC Viagem Rapida spawnado em SpawnPlanet id=%s", tostring(id))
    end
  end

  -- 5. Coordenador de Missões do Trade Post (Caça, Mineração e Fabricação) - praça aberta à direita
  if not world.getProperty("spacebound_questmaster_spawned") then
    local spawnPos = { pos[1] + 19.0, pos[2] + 2.0 }
    local id = world.spawnNpc(spawnPos, "human", "questmaster", 1, 4545, {
      scriptConfig = { uniqueId = "spacebound_questmaster" },
      identity = { name = "Coordenador de Missões", gender = "male" }
    })
    if id then
      world.setProperty("spacebound_questmaster_spawned", true)
      sb.logInfo("[SpaceBound] Coordenador de Missoes spawnado em SpawnPlanet id=%s", tostring(id))
    end
  end
end

local function relocateSpecialNpcs(pos)
  if world.getProperty("spacebound_layout_v6") then
    return
  end
  -- Usa a posição real da Máquina VR como referência central (x ≈ 408) para nunca sobrepor hologramas
  local vrX = pos[1] - 14.0
  local vrY = pos[2]
  local vrObjs = world.objectQuery(pos, 60, { name = "vrsimulator" }) or {}
  if #vrObjs > 0 then
    local vp = world.entityPosition(vrObjs[1])
    if vp then
      vrX = vp[1]
      vrY = vp[2]
    end
  end

  local stations = {
    shipinsurer = { x = vrX - 19.5, l = 1.2, r = 1.2 }, -- Ala esquerda bem visível
    shipdealer  = { x = vrX -  6.5, l = 0.8, r = 0.8 }, -- Salão principal à esquerda da Máquina VR (sem sobrepor!)
    travelagent = { x = vrX + 24.5, l = 0.9, r = 0.9 }, -- À direita do 2-Stop Teleshop (sem sobrepor o letreiro)
    questmaster = { x = vrX + 33.5, l = 1.0, r = 1.0 }, -- Praça aberta bem separado do Agente Estelar
  }
  local found = {}
  local npcs = world.npcQuery(pos, 85) or {}
  for _, eid in ipairs(npcs) do
    local ntype = world.npcType(eid)
    local st = ntype and stations[ntype] or nil
    if st and not found[ntype] then
      found[ntype] = eid
      world.sendEntityMessage(eid, "spacebound_relocate", { st.x, vrY + 2.0 }, st.l, st.r)
    end
  end
  if found.shipdealer and found.shipinsurer and found.travelagent and found.questmaster then
    world.setProperty("spacebound_layout_v6", true)
    sb.logInfo("[SpaceBound] NPCs especiais reposicionados sem sobreposicao em SpawnPlanet (layout v6, vrX=%s)!", tostring(math.floor(vrX)))
  end
end

function module.update(dt)
  -- A. Instância do Simulador VR na Nave da Classe (guiado por chat + setas holográficas)
  if world.getProperty("spacebound_vrtutorial") then
    return
  end

  -- B. Cidade Comercial SpawnPlanet
  if not world.getProperty("spacebound_spawnplanet") then
    return
  end

  if world.getProperty("spacebound_shipdealer_spawned")
     and world.getProperty("spacebound_vrsimulator_spawned")
     and world.getProperty("spacebound_shipinsurer_spawned")
     and world.getProperty("spacebound_travelagent_spawned")
     and world.getProperty("spacebound_questmaster_spawned")
     and world.getProperty("spacebound_layout_v6") then
    return
  end

  if outpostPromise then
    if outpostPromise:finished() then
      local pos = outpostPromise:succeeded() and outpostPromise:result() or nil
      outpostPromise = nil
      if pos then
        spawnSpawnPlanetEntities(pos)
        relocateSpecialNpcs(pos)
      end
    end
    return
  end

  checkTimer = checkTimer - (dt or 0.016)
  if checkTimer <= 0 then
    checkTimer = 1.5
    local players = world.players()
    if players and #players > 0 then
      outpostPromise = world.findUniqueEntity("outpost")
    end
  end
end
