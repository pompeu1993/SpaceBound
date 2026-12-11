local CONTRACTS = {
  {
    id = "sb_hunt_1",
    category = "CAÇA",
    color = "^orange;",
    title = "[CAÇA] Caça Básica - Elimine 3 Criaturas",
    kind = "hunt",
    targetCount = 3,
    reward = 350,
    desc = "Abata 3 criaturas em qualquer planeta"
  },
  {
    id = "sb_hunt_2",
    category = "CAÇA",
    color = "^red;",
    title = "[CAÇA] Caça Avançada - Elimine 8 Criaturas",
    kind = "hunt",
    targetCount = 8,
    reward = 900,
    desc = "Abata 8 criaturas hostis em planetas"
  },
  {
    id = "sb_mine_1",
    category = "MINERAÇÃO",
    color = "^cyan;",
    title = "[MINERAÇÃO] Extração de Carvão ou Cobre (10x)",
    kind = "item_any",
    items = { "coalore", "copperore" },
    itemLabel = "Carvão/Cobre",
    targetCount = 10,
    reward = 400
  },
  {
    id = "sb_mine_2",
    category = "MINERAÇÃO",
    color = "^#38bdf8;",
    title = "[MINERAÇÃO] Extração de Ferro ou Prata (10x)",
    kind = "item_any",
    items = { "ironore", "silverore" },
    itemLabel = "Ferro/Prata",
    targetCount = 10,
    reward = 800
  },
  {
    id = "sb_craft_1",
    category = "FABRICAÇÃO",
    color = "^green;",
    title = "[FABRICAÇÃO] Suprimentos - Fabrique 10 Tochas",
    kind = "item_any",
    items = { "torch" },
    itemLabel = "Tochas",
    targetCount = 10,
    reward = 300
  },
  {
    id = "sb_craft_2",
    category = "FABRICAÇÃO",
    color = "^#4ade80;",
    title = "[FABRICAÇÃO] Kit Médico - Fabrique 5 Bandagens",
    kind = "item_any",
    items = { "bandage" },
    itemLabel = "Bandagens",
    targetCount = 5,
    reward = 600
  }
}

function init()
  self.statusMsg = "^#cbd5e1;Missões exclusivas do Trade Post (Caça, Mineração e Fabricação). Ganhe Pixels!"
  refreshUi()
end

function update(dt)
  refreshUi()
end

function getActiveContracts()
  return player.getProperty("spacebound_contracts") or {}
end

function saveActiveContracts(map)
  player.setProperty("spacebound_contracts", map)
end

function countMatchingItems(items)
  local total = 0
  for _, name in ipairs(items or {}) do
    total = total + (player.hasCountOfItem(name) or 0)
  end
  return total
end

function consumeMatchingItems(items, needed)
  local rem = needed
  for _, name in ipairs(items or {}) do
    if rem <= 0 then break end
    local have = player.hasCountOfItem(name) or 0
    if have > 0 then
      local take = math.min(have, rem)
      if player.consumeItem({ name = name, count = take }) then
        rem = rem - take
      end
    end
  end
  return rem <= 0
end

function getProgress(c, activeMap)
  local totalKills = tonumber(player.getProperty("spacebound_huntKills")) or 0
  local entry = activeMap[c.id]
  if not entry then
    if c.kind == "hunt" then
      return false, 0, c.targetCount
    else
      return false, countMatchingItems(c.items), c.targetCount
    end
  end
  if c.kind == "hunt" then
    local startKills = tonumber(entry.startKills) or 0
    return true, math.max(0, totalKills - startKills), c.targetCount
  else
    return true, countMatchingItems(c.items), c.targetCount
  end
end

function refreshUi()
  local pixels = player.currency("money") or 0
  local totalKills = tonumber(player.getProperty("spacebound_huntKills")) or 0
  local activeMap = getActiveContracts()

  widget.setText("lblPixels", "^yellow;" .. tostring(pixels))
  widget.setText("lblHuntStat", "^cyan;Criaturas caçadas: " .. tostring(totalKills))
  widget.setText("lblStatus", self.statusMsg)

  for i, c in ipairs(CONTRACTS) do
    local isActive, cur, req = getProgress(c, activeMap)
    local ready = isActive and (cur >= req)
    widget.setText("lblTitle" .. i, c.color .. c.title)
    if isActive then
      local statusTxt = ready and "^green;PRONTO PARA ENTREGAR!" or string.format("^yellow;Em andamento: %d / %d", cur, req)
      widget.setText("lblProg" .. i, statusTxt)
      widget.setText("btnAction" .. i, ready and "RECEBER px" or "EM CURSO")
    else
      local hint = (c.kind == "hunt") and c.desc or string.format("Entregue %dx %s (você tem: %d)", req, c.itemLabel, cur)
      widget.setText("lblProg" .. i, "^#94a3b8;" .. hint)
      widget.setText("btnAction" .. i, "ACEITAR")
    end
    widget.setText("lblReward" .. i, string.format("^yellow;+%d px", c.reward))
  end
end

function handleAction(idx)
  local c = CONTRACTS[idx]
  if not c then return end
  local activeMap = getActiveContracts()
  local isActive, cur, req = getProgress(c, activeMap)

  if not isActive then
    -- Aceita contrato e registra missão real no Diário de Missões [J]!
    local totalKills = tonumber(player.getProperty("spacebound_huntKills")) or 0
    activeMap[c.id] = { acceptedAt = world.time(), startKills = totalKills }
    saveActiveContracts(activeMap)
    pcall(function() player.startQuest(c.id) end)
    self.statusMsg = string.format("^cyan;Contrato aceito: %s! Conclua e volte aqui para receber +%d Pixels.", c.title, c.reward)
    pane.playSound("/sfx/interface/clickon_success.ogg")
    refreshUi()
    return
  end

  if cur < req then
    self.statusMsg = string.format("^orange;Progresso insuficiente (%d / %d). Complete o objetivo e volte para receber +%d Pixels!", cur, req, c.reward)
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  -- Entrega itens (para Mineração / Fabricação) e paga recompensa em Pixels!
  if c.kind == "item_any" then
    if not consumeMatchingItems(c.items, req) then
      self.statusMsg = "^red;Não foi possível entregar os itens exigidos."
      pane.playSound("/sfx/interface/clickon_error.ogg")
      refreshUi()
      return
    end
  end

  activeMap[c.id] = nil
  saveActiveContracts(activeMap)
  player.addCurrency("money", c.reward)
  player.setProperty("spacebound_completed_" .. c.id, true)
  self.statusMsg = string.format("^green;MISSÃO CONCLUÍDA! Você recebeu +%d Pixels pelo contrato de %s!", c.reward, c.category)
  pane.playSound("/sfx/interface/ship_powerup.ogg")
  refreshUi()
end

function act1() handleAction(1) end
function act2() handleAction(2) end
function act3() handleAction(3) end
function act4() handleAction(4) end
function act5() handleAction(5) end
function act6() handleAction(6) end
