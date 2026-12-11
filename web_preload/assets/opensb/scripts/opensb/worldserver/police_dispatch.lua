-- SpaceBound: Despachante SERVER-SIDE da Polícia da Federação Galáctica (Carro Voador + Horda + Drones + Robôs)
-- Roda no WorldServer de todos os planetas! Garante spawn real em multiplayer com facção própria (enemy team 99),
-- totalmente separada dos monstros selvagens da natureza (enemy team 0/1) para que monstros da natureza ataquem policiais!
local module = {}
modules.police_dispatch = module

local checkTimer = 0
local playerTimers = {}
local playerInitialSent = {}
local lastAdminSpawnSeq = {}
local lastAdminClearSeq = {}

function module.init()
  checkTimer = 0.5
  playerTimers = {}
  playerInitialSent = {}
  lastAdminSpawnSeq = {}
  lastAdminClearSeq = {}
end

local function isSafeOrShipWorld()
  return world.getProperty("nonCombat") == true
      or world.getProperty("spacebound_spawnplanet") == true
      or world.getProperty("spacebound_vrtutorial") == true
      or world.getProperty("ship.level") ~= nil
end

local function countNearbyPolice(pos)
  local nearby = world.entityQuery(pos, 65, { includedTypes = { "npc", "monster" } })
  local count = 0
  for _, eid in ipairs(nearby) do
    local dt = world.entityDamageTeam(eid)
    if dt and dt.type == "enemy" and dt.team == 99 then
      count = count + 1
    end
  end
  return count
end

local function dispatchFederationWave(pid, ppos, stars)
  local policeCount = countNearbyPolice(ppos)
  local maxUnits = (stars >= 5) and 10 or ((stars >= 3) and 7 or 5)
  if policeCount >= maxUnits then
    return
  end

  local lvl = math.max(1, math.min(6, stars + 1))
  local side = (math.random() < 0.5) and -1 or 1
  local carPos = { ppos[1] + side * 16, ppos[2] + 14 }

  -- Verifica se há espaço aberto acima para o Carro Voador chegar; se estiver numa caverna fechada, envia esquadrão tático direto!
  local skyBlocked = world.lineTileCollision({ ppos[1], ppos[2] + 2 }, { ppos[1], ppos[2] + 15 })
  if not skyBlocked then
    local carId = world.spawnMonster("federationpatrolcar", carPos, {
      level = lvl,
      wantedStars = stars,
      targetPlayerId = pid,
      damageTeam = 99,
      damageTeamType = "enemy"
    })
    sb.logInfo("[SpaceBound Police SERVER] Carro Voador da Federacao despachado id=%s para jogador %s (estrelas=%s)", tostring(carId), tostring(pid), tostring(stars))
  else
    -- Jogador no subsolo/caverna: envia soldados + drone/robô tático direto perto dele!
    local soldierCount = (stars >= 4) and 3 or 2
    for i = 1, soldierCount do
      local offX = side * (6 + i * 2)
      world.spawnNpc({ ppos[1] + offX, ppos[2] + 2 }, "human", "federationsoldier", lvl, nil, {
        damageTeam = 99,
        damageTeamType = "enemy"
      })
    end
    if stars >= 3 then
      world.spawnMonster("peacekeeperdrone", { ppos[1] - side * 7, ppos[2] + 3 }, {
        level = lvl, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
      })
    end
    if stars >= 5 then
      world.spawnMonster("heavydrone", { ppos[1] + side * 8, ppos[2] + 4 }, {
        level = lvl + 1, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
      })
      world.spawnMonster("bobot", { ppos[1] + side * 6, ppos[2] + 2 }, {
        level = lvl + 1, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
      })
    end
    sb.logInfo("[SpaceBound Police SERVER] Esquadrao subterraneo da Federacao despachado para jogador %s (estrelas=%s)", tostring(pid), tostring(stars))
  end
end

local function handleAdminSpawn(pid, ppos, req)
  local kind = tostring(req.kind or "")
  if kind == "federationsoldier" then
    world.spawnNpc({ ppos[1] + 7, ppos[2] + 2 }, "human", "federationsoldier", 3, nil, {
      damageTeam = 99, damageTeamType = "enemy"
    })
  elseif kind == "federationpatrol" then
    world.spawnNpc({ ppos[1] + 7, ppos[2] + 2 }, "human", "federationpatrol", 3, nil, {
      scriptConfig = { patrolCenterX = ppos[1] + 7, patrolRadius = 14 }
    })
  elseif kind == "bandit" then
    world.spawnNpc({ ppos[1] + 7, ppos[2] + 2 }, "human", "bandit", 2, nil, {
      damageTeam = 2, damageTeamType = "enemy"
    })
  elseif kind == "federationpatrolcar" then
    world.spawnMonster("federationpatrolcar", { ppos[1] + 12, ppos[2] + 13 }, {
      level = 4, wantedStars = 5, targetPlayerId = pid, adminSpawned = true,
      damageTeam = 99, damageTeamType = "enemy"
    })
  elseif kind == "peacekeeperdrone" or kind == "heavydrone" or kind == "bobot" then
    local lvl = (kind == "peacekeeperdrone") and 3 or 5
    world.spawnMonster(kind, { ppos[1] + 7, ppos[2] + 3 }, {
      level = lvl, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
    })
  elseif kind == "poptop" or kind == "gleap" then
    -- Monstros selvagens da natureza usam facção padrão (enemy team 0), que ataca policiais (team 99)!
    world.spawnMonster(kind, { ppos[1] + 7, ppos[2] + 2 }, {
      level = 1, aggressive = true
    })
  end
  sb.logInfo("[SpaceBound Admin SERVER] Spawn '%s' executado para jogador %s", kind, tostring(pid))
end

local function handleAdminClear(ppos)
  local units = world.entityQuery(ppos, 70, { includedTypes = { "monster", "npc" } })
  for _, uid in ipairs(units) do
    local dt = world.entityDamageTeam(uid)
    if dt and dt.type == "enemy" then
      world.sendEntityMessage(uid, "spacebound_despawnPolice")
      if world.isMonster(uid) then
        world.callScriptedEntity(uid, "status.setResource", "health", 0)
      end
    end
  end
end

function module.update(dt)
  checkTimer = checkTimer - (dt or 0.016)
  if checkTimer > 0 then
    return
  end
  local stepDt = 0.45
  checkTimer = stepDt

  local players = world.players()
  if not players or #players == 0 then
    return
  end

  local safeWorld = isSafeOrShipWorld()

  for _, pid in ipairs(players) do
    local ppos = world.entityPosition(pid)
    if ppos then
      -- 1. Comandos de spawn/limpeza do Menu Admin (admin@teste.com)
      local spawnReq = world.entityStatusProperty(pid, "spacebound_adminSpawn")
      if type(spawnReq) == "table" and spawnReq.seq and spawnReq.seq ~= lastAdminSpawnSeq[pid] then
        lastAdminSpawnSeq[pid] = spawnReq.seq
        handleAdminSpawn(pid, ppos, spawnReq)
      end
      local clearSeq = world.entityStatusProperty(pid, "spacebound_adminClear")
      if clearSeq and clearSeq ~= lastAdminClearSeq[pid] then
        lastAdminClearSeq[pid] = clearSeq
        handleAdminClear(ppos)
      end

      -- 2. Despacho automático da Polícia da Federação Galáctica em planetas de combate
      if not safeWorld then
        local stars = tonumber(world.entityStatusProperty(pid, "spacebound_wantedStars")) or 0
        local spotted = world.entityStatusProperty(pid, "spacebound_policeSpotted")
        if stars > 0 then
          if not playerInitialSent[pid] then
            -- 1ª onda rápida logo após ficar procurado (1.5s)!
            playerTimers[pid] = (playerTimers[pid] or 1.5) - stepDt
            if playerTimers[pid] <= 0 then
              playerInitialSent[pid] = true
              playerTimers[pid] = math.max(9.0, 16.0 - stars * 1.4)
              dispatchFederationWave(pid, ppos, stars)
            end
          elseif spotted ~= false then
            -- Ondas de reforço contínuas enquanto avistado!
            playerTimers[pid] = (playerTimers[pid] or 12.0) - stepDt
            if playerTimers[pid] <= 0 then
              playerTimers[pid] = math.max(9.0, 16.0 - stars * 1.4)
              dispatchFederationWave(pid, ppos, stars)
            end
          end
        else
          -- Jogador despistou / zerou estrelas: reseta estado e dispensa carros voadores próximos
          if playerInitialSent[pid] then
            playerInitialSent[pid] = false
            playerTimers[pid] = 1.5
            local cars = world.entityQuery(ppos, 90, { includedTypes = { "monster" } })
            for _, cid in ipairs(cars) do
              world.sendEntityMessage(cid, "spacebound_despawnPolice")
            end
          else
            playerTimers[pid] = 1.5
          end
        end
      end
    end
  end
end
