-- SpaceBound: Despachante SERVER-SIDE da Horda T-800 da Polícia da Federação Galáctica (Teleporte + Zona Marcada)
-- Regras:
-- - SEM carro voador! Esquadrões Exterminadores T-800, Drones Caçadores HK e Robôs Exterminadores TELEPORTAM
--   a poucos metros (6-13 tiles) do jogador com flash carmesim e som de teleporte!
-- - SEM fuga por tempo! Uma Área de Spawn Policial fica marcada no local da infração com farol carmesim pulsante.
-- - O jogador deve sobreviver e eliminar TODA a horda para limpar seu nível de procurado.
-- - Em 5★ são 3 ondas progressivas de Exterminadores T-800 + Drones HK + Drones Pesados + Robôs Exterminadores.
-- - Ao matar todas as ondas da horda (incluindo todas as ondas de 5★), o nível de procurado reseta para 0★
--   e a área de spawn policial marcada DESAPARECE!
-- - Todas as unidades policiais usam facção exclusiva (damageTeam = 99, enemy), separada da natureza (team 0/1),
--   para que monstros selvagens da natureza continuem atacando os policiais e vice-versa!
local module = {}
modules.police_dispatch = module

local checkTimer = 0
local zones = {}
local lastAdminSpawnSeq = {}
local lastAdminClearSeq = {}

function module.init()
  checkTimer = 0.4
  zones = {}
  lastAdminSpawnSeq = {}
  lastAdminClearSeq = {}
end

local function isSafeOrShipWorld()
  return world.getProperty("nonCombat") == true
      or world.getProperty("spacebound_spawnplanet") == true
      or world.getProperty("spacebound_vrtutorial") == true
      or world.getProperty("ship.level") ~= nil
end

-- Efeito visual + som de teleporte carmesim Exterminador (sem dano)
local function playTeleportVfx(pos, withSound)
  local actions = {
    {
      action = "particle",
      specification = {
        type = "ember",
        size = 1.6,
        color = { 255, 32, 58, 255 },
        fade = 0.8,
        initialVelocity = { 0, 4.5 },
        finalVelocity = { 0, 12.0 },
        approach = { 0, 8 },
        timeToLive = 0.55,
        layer = "front",
        fullbright = true,
        variance = { position = { 0.8, 1.6 }, initialVelocity = { 2.5, 3.0 }, size = 0.5 }
      }
    },
    {
      action = "particle",
      specification = {
        type = "ember",
        size = 2.0,
        color = { 255, 110, 125, 255 },
        fade = 0.9,
        initialVelocity = { 0, 0 },
        timeToLive = 0.35,
        layer = "front",
        fullbright = true,
        variance = { position = { 0.5, 1.4 }, initialVelocity = { 4.0, 2.0 } }
      }
    }
  }
  if withSound then
    table.insert(actions, {
      action = "sound",
      options = { "/sfx/tools/teleport_down.ogg" }
    })
  end
  world.spawnProjectile("invisibleprojectile", pos, nil, { 0, 0 }, false, {
    timeToLive = 0.04,
    power = 0,
    damageTeam = { type = "ghostly" },
    actionOnReap = actions
  })
end

-- Farol tático carmesim pulsante marcando o local exato da infração enquanto a horda estiver ativa
local function pulseCrimeBeacon(originPos)
  if not originPos then return end
  world.spawnProjectile("invisibleprojectile", { originPos[1], originPos[2] + 0.6 }, nil, { 0, 0 }, false, {
    timeToLive = 0.04,
    power = 0,
    damageTeam = { type = "ghostly" },
    actionOnReap = {
      {
        action = "particle",
        specification = {
          type = "ember",
          size = 1.9,
          color = { 235, 22, 48, 235 },
          fade = 0.65,
          initialVelocity = { 0, 6.5 },
          finalVelocity = { 0, 13.0 },
          approach = { 0, 6 },
          timeToLive = 0.9,
          layer = "front",
          fullbright = true,
          variance = { position = { 1.4, 0.5 }, initialVelocity = { 0.7, 2.0 }, size = 0.5 }
        }
      },
      {
        action = "particle",
        specification = {
          type = "ember",
          size = 1.3,
          color = { 255, 95, 110, 220 },
          fade = 0.75,
          initialVelocity = { 0, 2.2 },
          timeToLive = 0.75,
          layer = "front",
          fullbright = true,
          variance = { position = { 2.0, 0.2 }, initialVelocity = { 1.8, 0.8 } }
        }
      }
    }
  })
end

-- Encontra posição segura ao ar livre a ~6..13 blocos do jogador (sem nascer dentro de paredes)
local function findTeleportPosNear(anchorPos, preferSide, distTiles, flying)
  local baseX = anchorPos[1]
  local baseY = anchorPos[2]
  local sides = { preferSide, -preferSide }

  for _, side in ipairs(sides) do
    for step = 0, 3 do
      local txi = math.floor(baseX + side * (distTiles + step * 1.5))
      if flying then
        for dy = 4, 8, 2 do
          local tyi = math.floor(baseY + dy)
          if not world.tileIsOccupied({ txi, tyi }, true) and not world.tileIsOccupied({ txi, tyi + 1 }, true) then
            return { txi + 0.5, tyi + 0.5 }
          end
        end
      else
        -- Busca superfície firme entre baseY+7 e baseY-8
        for dy = 7, -8, -1 do
          local groundY = math.floor(baseY + dy)
          local solidBelow = world.tileIsOccupied({ txi, groundY }, true)
          local clear1 = not world.tileIsOccupied({ txi, groundY + 1 }, true)
          local clear2 = not world.tileIsOccupied({ txi, groundY + 2 }, true)
          local clear3 = not world.tileIsOccupied({ txi, groundY + 3 }, true)
          if solidBelow and clear1 and clear2 and clear3 then
            return { txi + 0.5, groundY + 2.1 }
          end
        end
      end
    end
  end

  return { baseX + preferSide * 7.0, baseY + (flying and 4.5 or 2.2) }
end

local function maxWavesForStars(stars)
  if stars >= 5 then return 3 end
  if stars >= 3 then return 2 end
  return 1
end

-- Composição de cada onda por nível de procurado (1★ a 5★)
local function buildWaveSpecs(stars, waveIdx)
  local lvl = math.max(1, math.min(6, stars + 1))
  local specs = {}
  local function add(kind, isNpc, level, flying)
    table.insert(specs, { kind = kind, isNpc = isNpc, level = level or lvl, flying = flying == true })
  end

  if stars <= 1 then
    add("federationsoldier", true, 2, false)
    add("federationsoldier", true, 2, false)
  elseif stars == 2 then
    add("federationsoldier", true, 3, false)
    add("federationsoldier", true, 3, false)
    add("federationsoldier", true, 3, false)
    add("peacekeeperdrone", false, 3, true)
  elseif stars == 3 then
    if waveIdx == 1 then
      add("federationsoldier", true, 4, false)
      add("federationsoldier", true, 4, false)
      add("peacekeeperdrone", false, 4, true)
    else
      add("federationsoldier", true, 4, false)
      add("federationsoldier", true, 4, false)
      add("federationsoldier", true, 4, false)
      add("peacekeeperdrone", false, 4, true)
    end
  elseif stars == 4 then
    if waveIdx == 1 then
      add("federationsoldier", true, 5, false)
      add("federationsoldier", true, 5, false)
      add("federationsoldier", true, 5, false)
      add("peacekeeperdrone", false, 5, true)
    else
      add("federationsoldier", true, 5, false)
      add("federationsoldier", true, 5, false)
      add("heavydrone", false, 5, true)
      add("bobot", false, 5, false)
    end
  else
    -- 5★: 3 ondas completas e implacáveis de Exterminadores T-800 + Drones Sombrios + Robô Exterminador!
    if waveIdx == 1 then
      add("federationsoldier", true, 5, false)
      add("federationsoldier", true, 5, false)
      add("federationsoldier", true, 5, false)
      add("peacekeeperdrone", false, 5, true)
    elseif waveIdx == 2 then
      add("federationsoldier", true, 6, false)
      add("federationsoldier", true, 6, false)
      add("federationsoldier", true, 6, false)
      add("peacekeeperdrone", false, 6, true)
      add("heavydrone", false, 6, true)
    else
      add("federationsoldier", true, 6, false)
      add("federationsoldier", true, 6, false)
      add("federationsoldier", true, 6, false)
      add("federationsoldier", true, 6, false)
      add("heavydrone", false, 6, true)
      add("bobot", false, 6, false)
    end
  end

  return specs
end

local function spawnHordeUnit(spec, anchorPos, idx)
  local side = ((idx % 2) == 0) and 1 or -1
  local dist = 6.5 + ((idx * 1.9) % 5.5)
  local pos = findTeleportPosNear(anchorPos, side, dist, spec.flying)
  playTeleportVfx(pos, idx == 1)

  local eid = nil
  if spec.isNpc then
    eid = world.spawnNpc(pos, "glitch", spec.kind, spec.level, nil, {
      damageTeam = 99,
      damageTeamType = "enemy"
    })
  else
    eid = world.spawnMonster(spec.kind, pos, {
      level = spec.level,
      aggressive = true,
      damageTeam = 99,
      damageTeamType = "enemy"
    })
  end
  return eid
end

local function teleportWaveForZone(pid, zone, ppos)
  local specs = buildWaveSpecs(zone.stars, zone.wave)
  zone.units = {}
  zone.waveTotal = 0
  for i, spec in ipairs(specs) do
    local eid = spawnHordeUnit(spec, ppos, i)
    if eid then
      table.insert(zone.units, { id = eid, spec = spec })
      zone.waveTotal = zone.waveTotal + 1
    end
  end
  sb.logInfo(
    "[SpaceBound Police SERVER] Horda T-800 teleportada para jogador %s (estrelas=%d, onda=%d/%d, unidades=%d, zona=%d,%d)",
    tostring(pid), zone.stars, zone.wave, zone.maxWaves, zone.waveTotal,
    math.floor(zone.origin[1]), math.floor(zone.origin[2])
  )
end

local function pushHordeStatus(pid, zone, aliveCount)
  world.sendEntityMessage(pid, "spacebound_hordeStatus", {
    remaining = aliveCount,
    total = zone and zone.waveTotal or 0,
    wave = zone and zone.wave or 0,
    maxWaves = zone and zone.maxWaves or 0,
    zoneActive = zone ~= nil,
    zoneX = zone and math.floor(zone.origin[1] + 0.5) or 0,
    zoneY = zone and math.floor(zone.origin[2] + 0.5) or 0
  })
end

local function despawnZoneUnits(zone)
  if not zone or not zone.units then return end
  for _, u in ipairs(zone.units) do
    if u.id and world.entityExists(u.id) then
      if world.isMonster(u.id) then
        world.callScriptedEntity(u.id, "status.setResource", "health", 0)
      elseif world.isNpc(u.id) then
        world.callScriptedEntity(u.id, "status.setResource", "health", 0)
      end
    end
  end
  zone.units = {}
end

local function handleAdminSpawn(pid, ppos, req)
  local kind = tostring(req.kind or "")
  local pos = findTeleportPosNear(ppos, 1, 7.5, kind == "peacekeeperdrone" or kind == "heavydrone")
  playTeleportVfx(pos, true)

  if kind == "federationsoldier" then
    world.spawnNpc(pos, "glitch", "federationsoldier", 4, nil, {
      damageTeam = 99, damageTeamType = "enemy"
    })
  elseif kind == "federationpatrol" then
    world.spawnNpc(pos, "glitch", "federationpatrol", 3, nil, {
      scriptConfig = { patrolCenterX = pos[1], patrolRadius = 14 }
    })
  elseif kind == "bandit" then
    world.spawnNpc(pos, "human", "bandit", 2, nil, {
      damageTeam = 2, damageTeamType = "enemy"
    })
  elseif kind == "peacekeeperdrone" or kind == "heavydrone" or kind == "bobot" then
    local lvl = (kind == "peacekeeperdrone") and 4 or 5
    world.spawnMonster(kind, pos, {
      level = lvl, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
    })
  elseif kind == "poptop" or kind == "gleap" then
    -- Monstros selvagens da natureza usam facção padrão (enemy team 0), que ataca policiais (team 99)!
    world.spawnMonster(kind, pos, {
      level = 1, aggressive = true
    })
  end
  sb.logInfo("[SpaceBound Admin SERVER] Teleporte/spawn '%s' executado para jogador %s", kind, tostring(pid))
end

local function handleAdminClear(pid, ppos)
  if zones[pid] then
    despawnZoneUnits(zones[pid])
    zones[pid] = nil
  end
  local units = world.entityQuery(ppos, 80, { includedTypes = { "monster", "npc" } })
  for _, uid in ipairs(units) do
    local dt = world.entityDamageTeam(uid)
    if dt and dt.type == "enemy" then
      world.callScriptedEntity(uid, "status.setResource", "health", 0)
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
  local presentPlayers = {}

  for _, pid in ipairs(players) do
    presentPlayers[pid] = true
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
        handleAdminClear(pid, ppos)
      end

      -- 2. Sistema de Horda Policial por Teleporte + Área Marcada de Infração
      if not safeWorld then
        local stars = tonumber(world.entityStatusProperty(pid, "spacebound_wantedStars")) or 0
        if stars > 0 then
          local zone = zones[pid]
          if not zone then
            local cz = world.entityStatusProperty(pid, "spacebound_crimeZone")
            local origin = (type(cz) == "table" and cz.x and cz.y) and { cz.x, cz.y } or { ppos[1], ppos[2] }
            zone = {
              origin = origin,
              stars = stars,
              wave = 0,
              maxWaves = maxWavesForStars(stars),
              units = {},
              waveTotal = 0,
              nextWaveDelay = 1.1,
              beaconTimer = 0.2,
              repositionTimer = 4.0
            }
            zones[pid] = zone
          else
            -- Se o nível de procurado subiu (ex.: novo crime ou Admin +★ / 5★), atualiza a horda!
            if stars > zone.stars then
              zone.stars = stars
              zone.maxWaves = math.max(zone.maxWaves, maxWavesForStars(stars))
            end
          end

          -- Pulsa farol carmesim na Área de Spawn Policial marcada
          zone.beaconTimer = (zone.beaconTimer or 0) - stepDt
          if zone.beaconTimer <= 0 then
            zone.beaconTimer = 1.4
            pulseCrimeBeacon(zone.origin)
          end

          -- Aguarda teleporte da próxima onda
          if zone.nextWaveDelay > 0 then
            zone.nextWaveDelay = zone.nextWaveDelay - stepDt
            if zone.nextWaveDelay <= 0 then
              zone.wave = zone.wave + 1
              teleportWaveForZone(pid, zone, ppos)
            end
            pushHordeStatus(pid, zone, zone.waveTotal)
          else
            -- Verifica quantas unidades da onda atual continuam vivas
            local aliveUnits = {}
            zone.repositionTimer = (zone.repositionTimer or 4.0) - stepDt
            local doReposition = zone.repositionTimer <= 0
            if doReposition then
              zone.repositionTimer = 4.5
            end

            for idx, u in ipairs(zone.units) do
              if u.id and world.entityExists(u.id) then
                local upos = world.entityPosition(u.id)
                local hp = world.entityHealth(u.id)
                local isAlive = (not hp) or (hp[1] and hp[1] > 0)
                if isAlive and upos then
                  -- Sem fuga: se o jogador correu muito longe (> 58 blocos), a unidade T-800 re-teleporta perto dele!
                  if doReposition then
                    local dx = upos[1] - ppos[1]
                    local dy = upos[2] - ppos[2]
                    if (dx * dx + dy * dy) > (58 * 58) then
                      local newPos = findTeleportPosNear(ppos, (idx % 2 == 0) and 1 or -1, 9.0, u.spec.flying)
                      playTeleportVfx(newPos, idx == 1)
                      world.callScriptedEntity(u.id, "mcontroller.setPosition", newPos)
                    end
                  end
                  table.insert(aliveUnits, u)
                end
              end
            end
            zone.units = aliveUnits
            local aliveCount = #aliveUnits

            if aliveCount == 0 then
              if zone.wave < zone.maxWaves then
                -- Próxima onda da horda teleporta em 2.2s!
                zone.nextWaveDelay = 2.2
                zone.waveTotal = 0
                pushHordeStatus(pid, zone, 0)
              else
                -- TODA A HORDA FOI ELIMINADA (incluindo todas as ondas de 5★)!
                local clearedStars = zone.stars
                zones[pid] = nil
                local msg = (clearedStars >= 5)
                  and "HORDA 5★ ELIMINADA! Todas as ondas foram destruídas — procurado zerado (0★) e área de spawn policial removida!"
                  or string.format("HORDA %d★ ELIMINADA! Nível de procurado zerado (0★) e área de spawn policial removida!", clearedStars)
                world.sendEntityMessage(pid, "spacebound_hordeCleared", true, msg)
                sb.logInfo("[SpaceBound Police SERVER] Jogador %s eliminou toda a horda %d★! Zona marcada removida.", tostring(pid), clearedStars)
              end
            else
              pushHordeStatus(pid, zone, aliveCount)
            end
          end
        else
          -- Estrelas zeradas (prisão ou comando admin): remove área de spawn policial marcada e limpa remanescentes
          if zones[pid] then
            despawnZoneUnits(zones[pid])
            zones[pid] = nil
            pushHordeStatus(pid, nil, 0)
          end
        end
      end
    end
  end

  -- Limpa zonas órfãs de jogadores que saíram do mundo
  for pid, zone in pairs(zones) do
    if not presentPlayers[pid] then
      despawnZoneUnits(zone)
      zones[pid] = nil
    end
  end
end
