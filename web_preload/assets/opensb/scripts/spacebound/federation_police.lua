require "/scripts/util.lua"

local FirstMetaDungeonId = 65520
local BiomeMicrodungeonId = 65533
local EVASION_SECONDS = 18.0
local SOLDIER_SIGHT_RANGE = 22.0
local VEHICLE_SIGHT_RANGE = 26.0
local SOLDIER_HALF_CONE = 0.54 -- ~31 graus

function init()
  self.damageQuery = select(2, status.inflictedDamageSince())
  self.evasionTimer = EVASION_SECONDS
  self.sightCheckTimer = 0.0
  self.lastPixels = player.currency("money") or 0
  self.wasDead = false
  self.lastSyncedStars = -1
  self.lastSyncedSpotted = nil

  player.setProperty("spacebound_evasionMax", EVASION_SECONDS)
  syncStatusToServer(getStars(), false)

  -- 1. Roubo de blocos/casas de vilas, cidades e dungeons habitadas
  message.setHandler("tileBroken", function(_, _, position, layer, materialId, dungeonId, harvested)
    if world.getProperty("nonCombat") then return end
    if dungeonId and (dungeonId < FirstMetaDungeonId or dungeonId == BiomeMicrodungeonId) then
      if hasNearbyInnocentNpc(position, 48) then
        registerCrime("theft_house", 1, nil, "Invasão e roubo de residência!")
      end
    end
  end)

  -- 2. Roubo de objetos/móveis/baús de casas e NPCs
  message.setHandler("tileEntityBroken", function(_, _, position, entityType, objectName)
    if world.getProperty("nonCombat") then return end
    if entityType == "object" then
      local nearNpc = hasNearbyInnocentNpc(position, 55)
      if nearNpc then
        registerCrime("theft_item", 1, objectName, "Roubo de item (" .. tostring(objectName or "objeto") .. ")!")
      end
    end
  end)

  -- 3. Handler para registrar crime manualmente ou via eventos externos
  message.setHandler("spacebound_addCrime", function(_, _, starsToAdd, reason, stolenItem)
    registerCrime("manual", tonumber(starsToAdd) or 1, stolenItem, reason or "Crime contra a Federação Galáctica!")
  end)

  -- 4. Handler para prisão acionada (terra ou espaço)
  message.setHandler("spacebound_arrestNow", function(_, _, reason)
    executeArrest(reason or "Você foi preso pela Polícia da Federação Galáctica!")
  end)

  -- 5. Handler para despiste imediato (fuga do planeta ou comando admin)
  message.setHandler("spacebound_evadeNow", function(_, _, reason)
    evadePolice(reason or "Você fugiu do planeta e DESPISTOU a Polícia da Federação Galáctica!")
  end)
end

-- Replica wantedStars e policeSpotted para o WorldServer via statusProperty (sincronizado em rede!)
function syncStatusToServer(stars, spotted)
  if stars ~= self.lastSyncedStars then
    self.lastSyncedStars = stars
    status.setStatusProperty("spacebound_wantedStars", stars)
  end
  if spotted ~= self.lastSyncedSpotted then
    self.lastSyncedSpotted = spotted
    status.setStatusProperty("spacebound_policeSpotted", spotted)
  end
end

function hasNearbyInnocentNpc(pos, radius)
  if not pos then return false end
  local npcs = world.entityQuery(pos, radius or 45, { includedTypes = { "npc" } })
  for _, nid in ipairs(npcs) do
    local dt = world.entityDamageTeam(nid)
    if dt and (dt.type == "friendly" or dt.type == "passive") then
      return true
    end
  end
  return false
end

function getStars()
  return tonumber(player.getProperty("spacebound_wantedStars")) or 0
end

function setStars(n)
  local clamped = math.max(0, math.min(5, math.floor(n)))
  player.setProperty("spacebound_wantedStars", clamped)
  player.setProperty("spacebound_underPoliceAttack", clamped > 0)
  syncStatusToServer(clamped, clamped > 0)
  return clamped
end

function recordStolenItem(itemName)
  if not itemName or itemName == "" then return end
  local stolen = player.getProperty("spacebound_stolenItems") or {}
  stolen[itemName] = (tonumber(stolen[itemName]) or 0) + 1
  player.setProperty("spacebound_stolenItems", stolen)
  local totalCount = 0
  for _, cnt in pairs(stolen) do totalCount = totalCount + (tonumber(cnt) or 0) end
  player.setProperty("spacebound_stolenCount", totalCount)
end

function registerCrime(kind, deltaStars, stolenItemName, reason)
  local prev = getStars()
  local nextStars = setStars(prev + (deltaStars or 1))
  self.evasionTimer = EVASION_SECONDS
  player.setProperty("spacebound_policeSpotted", true)
  player.setProperty("spacebound_evasionRemaining", EVASION_SECONDS)
  syncStatusToServer(nextStars, true)

  if stolenItemName then
    recordStolenItem(stolenItemName)
  end

  -- Acumula XP de crime (perdida ao ser preso)
  local crimeXp = (tonumber(player.getProperty("spacebound_crimeXp")) or 0) + 25 * (deltaStars or 1)
  player.setProperty("spacebound_crimeXp", crimeXp)
  player.setProperty("spacebound_lastCrimeReason", reason or "Crime detectado")

  if nextStars > prev then
    local starIcons = string.rep("*", nextStars)
    sb.logInfo("[SpaceBound Police] Jogador %s ganhou estrela(s): %s (%s)", tostring(player.id()), starIcons, tostring(reason))
  end
end

-- Verifica se alguma unidade da POLÍCIA DA FEDERAÇÃO (team 99) tem o jogador no cone/raio de vista!
-- Monstros selvagens da natureza (team 0/1) NÃO contam como visão policial!
function isPlayerSpottedByPolice()
  local ppos = world.entityPosition(player.id())
  if not ppos then return false end

  local nearby = world.entityQuery(ppos, 32, { includedTypes = { "npc", "monster" } })
  for _, eid in ipairs(nearby) do
    local dt = world.entityDamageTeam(eid)
    local isFedPolice = dt and dt.type == "enemy" and dt.team == 99
    if isFedPolice then
      local epos = world.entityPosition(eid)
      if epos then
        local dx = ppos[1] - epos[1]
        local dy = ppos[2] - epos[2]
        local dist = math.sqrt(dx * dx + dy * dy)
        if world.isNpc(eid) then
          local eye = { epos[1], epos[2] + 0.72 }
          if dist <= SOLDIER_SIGHT_RANGE then
            local vel = world.entityVelocity(eid) or { 0, 0 }
            local facingRight = (vel[1] > 0.1) or (vel[1] >= -0.1 and dx >= 0)
            local baseAng = facingRight and 0 or math.pi
            local toPlayerAng = math.atan(dy, dx)
            local angDiff = math.abs(math.atan(math.sin(toPlayerAng - baseAng), math.cos(toPlayerAng - baseAng)))
            if (angDiff <= SOLDIER_HALF_CONE or dist <= 2.8) and not world.lineTileCollision(eye, ppos) then
              return true
            end
          end
        else
          -- Carro voador, Drones e Robôs policiais (team 99)
          if dist <= VEHICLE_SIGHT_RANGE and not world.lineTileCollision(epos, ppos) then
            return true
          end
        end
      end
    end
  end
  return false
end

function evadePolice(reason)
  local prev = getStars()
  player.setProperty("spacebound_wantedStars", 0)
  player.setProperty("spacebound_underPoliceAttack", false)
  player.setProperty("spacebound_policeSpotted", false)
  player.setProperty("spacebound_evasionRemaining", 0)
  player.setProperty("spacebound_crimeWorldId", "")
  player.setProperty("spacebound_lastEvadedMsg", reason or "Polícia da Federação despistada!")
  self.evasionTimer = EVASION_SECONDS
  syncStatusToServer(0, false)

  if prev > 0 then
    sb.logInfo("[SpaceBound Police] Policia despistada pelo jogador %s: %s", tostring(player.id()), tostring(reason))
  end
end

function executeArrest(reason)
  local stolen = player.getProperty("spacebound_stolenItems") or {}
  local confiscatedItems = 0
  for itemName, cnt in pairs(stolen) do
    local n = tonumber(cnt) or 0
    if n > 0 then
      if player.consumeItem({ name = itemName, count = n }) then
        confiscatedItems = confiscatedItems + n
      end
    end
  end

  local crimePixels = tonumber(player.getProperty("spacebound_crimePixels")) or 0
  local curPixels = player.currency("money") or 0
  local takenPixels = math.min(curPixels, crimePixels)
  if takenPixels > 0 then
    player.consumeCurrency("money", takenPixels)
  end

  local crimeXp = tonumber(player.getProperty("spacebound_crimeXp")) or 0

  -- Limpa registros de crime
  player.setProperty("spacebound_wantedStars", 0)
  player.setProperty("spacebound_underPoliceAttack", false)
  player.setProperty("spacebound_policeSpotted", false)
  player.setProperty("spacebound_evasionRemaining", 0)
  player.setProperty("spacebound_crimeWorldId", "")
  player.setProperty("spacebound_stolenItems", {})
  player.setProperty("spacebound_stolenCount", 0)
  player.setProperty("spacebound_crimePixels", 0)
  player.setProperty("spacebound_crimeXp", 0)
  syncStatusToServer(0, false)

  -- Se o jogador possui nave, ela é APREENDIDA pela Federação!
  local upgrades = player.shipUpgrades() or {}
  local hadShip = (upgrades.shipLevel or 0) >= 1
  if hadShip then
    player.setProperty("spacebound_shipSeized", true)
    player.setProperty("spacebound_destroyedShipLevel", math.max(3, upgrades.shipLevel or 3))
  end

  player.setProperty("spacebound_lastArrestSummary", string.format(
    "%s Itens roubados confiscados: %d | Pixels/XP do roubo perdidos: %d px / %d XP%s",
    tostring(reason), confiscatedItems, takenPixels, crimeXp,
    hadShip and " | SUA NAVE FOI APREENDIDA!" or ""
  ))

  player.setProperty("spacebound_pendingArrestSync", true)
end

function update(dt)
  local stars = getStars()

  -- 1. Rastreia ganho de Pixels durante a onda de crime (confiscados se for preso!)
  local curPixels = player.currency("money") or 0
  if stars > 0 and curPixels > self.lastPixels then
    local gained = curPixels - self.lastPixels
    local cp = (tonumber(player.getProperty("spacebound_crimePixels")) or 0) + gained
    player.setProperty("spacebound_crimePixels", cp)
  end
  self.lastPixels = curPixels

  -- 2. Detecta abate de monstros (Missões de Caça do Trade Post) e ataque/assassinato de NPCs inocentes ou policiais!
  local notifications, nextStep = status.inflictedDamageSince(self.damageQuery)
  self.damageQuery = nextStep
  if notifications then
    for _, n in ipairs(notifications) do
      local tid = n.targetEntityId
      if tid and world.entityExists(tid) then
        if world.isMonster(tid) and n.hitType == "Kill" then
          local dtM = world.entityDamageTeam(tid)
          if not (dtM and dtM.team == 99) then
            local kills = (tonumber(player.getProperty("spacebound_huntKills")) or 0) + 1
            player.setProperty("spacebound_huntKills", kills)
          end
        elseif world.isNpc(tid) then
          local dtTeam = world.entityDamageTeam(tid)
          if dtTeam and (dtTeam.type == "friendly" or dtTeam.type == "passive") then
            if n.hitType == "Kill" then
              registerCrime("murder", 2, nil, "Assassinato de cidadão/oficial inocente!")
            elseif (n.damageDealt or 0) > 0 then
              registerCrime("assault", 1, nil, "Ataque a cidadão/oficial inocente!")
            end
          elseif dtTeam and dtTeam.type == "enemy" and dtTeam.team == 99 and n.hitType == "Kill" then
            -- Abater soldado da Federação aumenta nível de procurado!
            registerCrime("kill_officer", 1, nil, "Abate de oficial da Federação Galáctica!")
          end
        end
      end
    end
  end

  -- 3. Verifica morte em terra enquanto procurado -> PRESO PELA FEDERAÇÃO!
  local hp = status.resource("health") or 1
  if hp <= 0 and not self.wasDead then
    self.wasDead = true
    if stars > 0 then
      executeArrest("Você foi abatido e PRESO pela Polícia da Federação Galáctica!")
      return
    end
  elseif hp > 0 then
    self.wasDead = false
  end

  -- 4. Sistema de Visão / Despiste Furtivo + Sincronização com WorldServer (despacho do Carro Voador no servidor!)
  if stars > 0 then
    local inCombatPlanet = (not world.getProperty("nonCombat"))
      and (not world.getProperty("spacebound_spawnplanet"))
      and (not world.getProperty("spacebound_vrtutorial"))
      and (world.getProperty("ship.level") == nil)

    if inCombatPlanet then
      self.sightCheckTimer = (self.sightCheckTimer or 0) - dt
      local spotted = player.getProperty("spacebound_policeSpotted") == true
      if self.sightCheckTimer <= 0 then
        self.sightCheckTimer = 0.25
        spotted = isPlayerSpottedByPolice()
        player.setProperty("spacebound_policeSpotted", spotted)
      end
      syncStatusToServer(stars, spotted)

      if spotted then
        self.evasionTimer = EVASION_SECONDS
        player.setProperty("spacebound_evasionRemaining", EVASION_SECONDS)
      else
        self.evasionTimer = math.max(0, (self.evasionTimer or EVASION_SECONDS) - dt)
        player.setProperty("spacebound_evasionRemaining", self.evasionTimer)
        if self.evasionTimer <= 0 then
          evadePolice("Você se escondeu fora do raio de visão e DESPISTOU a Polícia da Federação Galáctica!")
          return
        end
      end
    else
      player.setProperty("spacebound_policeSpotted", true)
      player.setProperty("spacebound_evasionRemaining", EVASION_SECONDS)
      syncStatusToServer(stars, true)
    end
  else
    self.evasionTimer = EVASION_SECONDS
    syncStatusToServer(0, false)
  end
end
