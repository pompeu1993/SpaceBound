-- SpaceBound: Sistema Client-Side da Polícia da Federação Galáctica (Horda T-800 por Teleporte)
-- Regras:
-- - SEM fuga por tempo: não existe timer para despistar a polícia.
-- - Quando o jogador comete uma infração (roubo de casa/item ou ataque a inocente), a zona da infração é marcada.
-- - Uma horda de Exterminadores T-800 (e Drones HK / Robôs Exterminadores em níveis altos) teleporta perto do jogador.
-- - Abater unidades da horda NÃO sobe mais estrelas — o nível de procurado só zera para 0★ quando TODA a horda
--   (incluindo todas as ondas de 5★) for eliminada, removendo a área de spawn marcada!
-- - Morrer enquanto procurado = PRESO pela Federação (confisco de itens roubados, pixels/XP do crime e apreensão da nave).
require "/scripts/util.lua"

local FirstMetaDungeonId = 65520
local BiomeMicrodungeonId = 65533

function init()
  self.damageQuery = select(2, status.inflictedDamageSince())
  self.lastPixels = player.currency("money") or 0
  self.wasDead = false
  self.lastSyncedStars = -1
  self.lastSyncedZoneKey = ""

  syncStatusToServer(getStars())

  -- 1. Roubo de blocos/casas de vilas, cidades e dungeons habitadas
  message.setHandler("tileBroken", function(_, _, position, layer, materialId, dungeonId, harvested)
    if world.getProperty("nonCombat") then return end
    if dungeonId and (dungeonId < FirstMetaDungeonId or dungeonId == BiomeMicrodungeonId) then
      if hasNearbyInnocentNpc(position, 48) then
        registerCrime("theft_house", 1, nil, "Invasão e roubo de residência!", position)
      end
    end
  end)

  -- 2. Roubo de objetos/móveis/baús de casas e NPCs
  message.setHandler("tileEntityBroken", function(_, _, position, entityType, objectName)
    if world.getProperty("nonCombat") then return end
    if entityType == "object" then
      if hasNearbyInnocentNpc(position, 55) then
        registerCrime("theft_item", 1, objectName, "Roubo de item (" .. tostring(objectName or "objeto") .. ")!", position)
      end
    end
  end)

  -- 3. Handler para registrar crime manualmente ou via painel Admin / eventos externos
  message.setHandler("spacebound_addCrime", function(_, _, starsToAdd, reason, stolenItem)
    local ppos = world.entityPosition(player.id())
    registerCrime("manual", tonumber(starsToAdd) or 1, stolenItem, reason or "Infração contra a Federação Galáctica!", ppos)
  end)

  -- 4. Handler para prisão acionada
  message.setHandler("spacebound_arrestNow", function(_, _, reason)
    executeArrest(reason or "Você foi preso pela Polícia da Federação Galáctica!")
  end)

  -- 5. Atualização ao vivo do estado da Horda enviada pelo WorldServer (police_dispatch.lua)
  message.setHandler("spacebound_hordeStatus", function(_, _, info)
    if type(info) ~= "table" then return end
    player.setProperty("spacebound_hordeRemaining", tonumber(info.remaining) or 0)
    player.setProperty("spacebound_hordeTotal", tonumber(info.total) or 0)
    player.setProperty("spacebound_hordeWave", tonumber(info.wave) or 1)
    player.setProperty("spacebound_hordeMaxWaves", tonumber(info.maxWaves) or 1)
    player.setProperty("spacebound_crimeZoneActive", info.zoneActive == true)
    if info.zoneX then player.setProperty("spacebound_crimeZoneX", tonumber(info.zoneX) or 0) end
    if info.zoneY then player.setProperty("spacebound_crimeZoneY", tonumber(info.zoneY) or 0) end
  end)

  -- 6. Toda a horda foi eliminada (ou limpa pelo Admin) -> reseta nível de procurado para 0★ e remove zona marcada!
  message.setHandler("spacebound_hordeCleared", function(_, _, wasVictory, msg)
    clearWantedAndZone(wasVictory == true, msg)
  end)
end

function getStars()
  return tonumber(player.getProperty("spacebound_wantedStars")) or 0
end

function syncStatusToServer(stars)
  if stars ~= self.lastSyncedStars then
    self.lastSyncedStars = stars
    status.setStatusProperty("spacebound_wantedStars", stars)
  end
  local zActive = player.getProperty("spacebound_crimeZoneActive") == true
  local zx = tonumber(player.getProperty("spacebound_crimeZoneX")) or 0
  local zy = tonumber(player.getProperty("spacebound_crimeZoneY")) or 0
  local zKey = zActive and string.format("1:%d:%d", math.floor(zx), math.floor(zy)) or "0"
  if zKey ~= self.lastSyncedZoneKey then
    self.lastSyncedZoneKey = zKey
    if zActive then
      status.setStatusProperty("spacebound_crimeZone", { x = zx, y = zy, active = true })
    else
      status.setStatusProperty("spacebound_crimeZone", nil)
    end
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

function setStars(n)
  local clamped = math.max(0, math.min(5, math.floor(n)))
  player.setProperty("spacebound_wantedStars", clamped)
  player.setProperty("spacebound_underPoliceAttack", clamped > 0)
  syncStatusToServer(clamped)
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

function registerCrime(kind, deltaStars, stolenItemName, reason, crimePos)
  local prev = getStars()
  local nextStars = setStars(prev + (deltaStars or 1))

  -- Marca o ponto exato da infração (se ainda não havia zona marcada ativa)
  if player.getProperty("spacebound_crimeZoneActive") ~= true then
    local pos = crimePos or world.entityPosition(player.id()) or { 0, 0 }
    player.setProperty("spacebound_crimeZoneActive", true)
    player.setProperty("spacebound_crimeZoneX", math.floor(pos[1] + 0.5))
    player.setProperty("spacebound_crimeZoneY", math.floor(pos[2] + 0.5))
  end
  syncStatusToServer(nextStars)

  if stolenItemName then
    recordStolenItem(stolenItemName)
  end

  local crimeXp = (tonumber(player.getProperty("spacebound_crimeXp")) or 0) + 25 * (deltaStars or 1)
  player.setProperty("spacebound_crimeXp", crimeXp)
  player.setProperty("spacebound_lastCrimeReason", reason or "Infração detectada")

  if nextStars > prev then
    local starIcons = string.rep("*", nextStars)
    sb.logInfo("[SpaceBound Police] Jogador %s procurado %s (%s) — Horda T-800 acionada!", tostring(player.id()), starIcons, tostring(reason))
  end
end

function clearWantedAndZone(wasVictory, msg)
  local prev = getStars()
  player.setProperty("spacebound_wantedStars", 0)
  player.setProperty("spacebound_underPoliceAttack", false)
  player.setProperty("spacebound_hordeRemaining", 0)
  player.setProperty("spacebound_hordeTotal", 0)
  player.setProperty("spacebound_hordeWave", 0)
  player.setProperty("spacebound_hordeMaxWaves", 0)
  player.setProperty("spacebound_crimeZoneActive", false)
  player.setProperty("spacebound_crimeZoneX", 0)
  player.setProperty("spacebound_crimeZoneY", 0)
  syncStatusToServer(0)

  if wasVictory then
    local text = msg or (prev >= 5
      and "HORDA 5★ ELIMINADA! Área de spawn policial desativada e nível de procurado zerado!"
      or "HORDA ELIMINADA! Área de spawn policial removida e nível de procurado zerado!")
    player.setProperty("spacebound_lastHordeClearedMsg", text)
    sb.logInfo("[SpaceBound Police] Horda eliminada pelo jogador %s: %s", tostring(player.id()), text)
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

  -- Zera procurado, zona marcada e itens roubados
  clearWantedAndZone(false)
  player.setProperty("spacebound_stolenItems", {})
  player.setProperty("spacebound_stolenCount", 0)
  player.setProperty("spacebound_crimePixels", 0)
  player.setProperty("spacebound_crimeXp", 0)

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

  -- 2. Detecta abate de monstros (Missões de Caça do Trade Post) e ataques/assassinatos de cidadãos/patrulhas pacíficas
  -- IMPORTANTE: Abater unidades da horda policial (team == 99) NÃO sobe estrelas — permite zerar a horda matando todos!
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
            local tpos = world.entityPosition(tid) or world.entityPosition(player.id())
            if n.hitType == "Kill" then
              registerCrime("murder", 2, nil, "Assassinato de cidadão/oficial inocente!", tpos)
            elseif (n.damageDealt or 0) > 0 then
              registerCrime("assault", 1, nil, "Ataque a cidadão/oficial inocente!", tpos)
            end
          end
        end
      end
    end
  end

  -- 3. Verifica morte enquanto procurado -> PRESO PELA FEDERAÇÃO!
  local hp = status.resource("health") or 1
  if hp <= 0 and not self.wasDead then
    self.wasDead = true
    if stars > 0 then
      executeArrest("Você foi abatido pela Horda T-800 e PRESO pela Federação Galáctica!")
      return
    end
  elseif hp > 0 then
    self.wasDead = false
  end

  -- 4. Mantém wantedStars e crimeZone sincronizados continuamente com o WorldServer (SEM timer de fuga!)
  if stars > 0 and player.getProperty("spacebound_crimeZoneActive") ~= true then
    local ppos = world.entityPosition(player.id())
    if ppos then
      player.setProperty("spacebound_crimeZoneActive", true)
      player.setProperty("spacebound_crimeZoneX", math.floor(ppos[1] + 0.5))
      player.setProperty("spacebound_crimeZoneY", math.floor(ppos[2] + 0.5))
    end
  end
  syncStatusToServer(stars)
end
