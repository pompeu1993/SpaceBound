local SPECIES_INFO = {
  human   = { label = "Humana",  icon = "/interface/scripted/shipshop/shipicon_human.png" },
  avian   = { label = "Avian",   icon = "/interface/scripted/shipshop/shipicon_avian.png" },
  apex    = { label = "Apex",    icon = "/interface/scripted/shipshop/shipicon_apex.png" },
  floran  = { label = "Floran",  icon = "/interface/scripted/shipshop/shipicon_floran.png" },
  hylotl  = { label = "Hylotl",  icon = "/interface/scripted/shipshop/shipicon_hylotl.png" },
  glitch  = { label = "Glitch",  icon = "/interface/scripted/shipshop/shipicon_glitch.png" },
  novakid = { label = "Novakid", icon = "/interface/scripted/shipshop/shipicon_novakid.png" }
}

function init()
  self.ships = config.getParameter("ships", {})
  self.selectedIndex = 1
  self.statusMsg = nil
  self.justPurchased = false
  local sp = string.lower(tostring(player.species() or "human"))
  self.speciesInfo = SPECIES_INFO[sp] or SPECIES_INFO.human
  widget.setImage("imgShipIcon", self.speciesInfo.icon)
  refreshUi()
end

function update(dt)
  refreshUi()
end

function currentShip()
  return self.ships[self.selectedIndex]
end

function hasPilotLicense()
  return player.getProperty("spacebound_pilotLicense") == true
end

function isShipUnavailable()
  return player.getProperty("spacebound_shipSeized") == true
      or player.getProperty("spacebound_shipDestroyed") == true
end

function hasShipOwned(ship)
  if not ship then return false end
  if self.justPurchased then return true end
  if isShipUnavailable() then return false end
  local upgrades = player.shipUpgrades() or {}
  local lvl = upgrades.shipLevel or 0
  return lvl >= (ship.shipLevel or 3)
end

function hasAnyShip()
  if self.justPurchased then return true end
  if isShipUnavailable() then return false end
  local upgrades = player.shipUpgrades() or {}
  return (upgrades.shipLevel or 0) >= 1
end

function refreshUi()
  local ship = currentShip()
  if not ship then return end

  local pixels = player.currency("money") or 0
  local licensed = hasPilotLicense()
  local seized = isShipUnavailable()
  local owned = hasShipOwned(ship)
  local canBeam = hasAnyShip()
  local price = ship.price or 1000

  widget.setText("lblPixels", "^yellow;" .. tostring(pixels))
  if licensed then
    widget.setText("lblCatalogCount", "^green;Licença de Piloto: APROVADA OK")
  else
    widget.setText("lblCatalogCount", "^red;Licença de Piloto: NECESSÁRIA!")
  end

  local clsName = (self.speciesInfo and self.speciesInfo.label) or "Humana"
  widget.setText("lblShipName", "^cyan;Nave Classe " .. clsName)
  widget.setText("lblShipSubtitle", "^#94a3b8;Nave da sua classe (" .. clsName .. ", Nivel 3) * Pronta p/ voar")
  widget.setText("lblShipDesc", ship.description or "")
  widget.setText("lblPrice", string.format("^yellow;%d Pixels", price))

  if seized then
    widget.setText("lblOwnedBadge", "^red;[NAVE APREENDIDA]")
    widget.setText("btnBuy", "LIBERAR NO SEGURO")
    widget.setButtonEnabled("btnBuy", false)
  elseif owned then
    widget.setText("lblOwnedBadge", "^green;[ADQUIRIDA]")
    widget.setText("btnBuy", "NAVE ADQUIRIDA")
    widget.setButtonEnabled("btnBuy", false)
  elseif not licensed then
    widget.setText("lblOwnedBadge", "^red;[SEM LICENÇA VR]")
    widget.setText("btnBuy", "REQUER LICENÇA")
    widget.setButtonEnabled("btnBuy", true)
  else
    if pixels >= price then
      widget.setText("lblOwnedBadge", "^green;Disponível")
    else
      widget.setText("lblOwnedBadge", "^orange;Faltam " .. tostring(price - pixels))
    end
    widget.setText("btnBuy", "COMPRAR NAVE")
    widget.setButtonEnabled("btnBuy", true)
  end

  widget.setButtonEnabled("btnBeam", canBeam)

  if self.statusMsg then
    widget.setText("lblStatus", self.statusMsg)
  elseif seized then
    widget.setText("lblStatus", "^orange;Sua nave foi apreendida pela Federação! Fale com o Corretor de Seguros em SpawnPlanet para liberá-la.")
  elseif owned then
    widget.setText("lblStatus", "^green;Sua nave está pronta com combustível cheio e Manipulador equipado! Clique em Subir para a Nave.")
  elseif not licensed then
    widget.setText("lblStatus", "^red;Você precisa da Licença de Piloto! Use a Máquina de Realidade Virtual ao lado para fazer o tutorial.")
  elseif pixels < price then
    widget.setText("lblStatus", string.format("^#cbd5e1;Licença OK! Você precisa de ^yellow;%d Pixels^#cbd5e1; para comprar esta nave.", price))
  else
    widget.setText("lblStatus", "^green;Licença aprovada e saldo suficiente! Clique em COMPRAR NAVE.")
  end
end

function buyShip()
  local ship = currentShip()
  if not ship then return end

  if isShipUnavailable() then
    self.statusMsg = "^orange;Sua nave está apreendida! Fale com o Corretor de Seguros em SpawnPlanet para liberá-la."
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  if hasShipOwned(ship) then
    self.statusMsg = "^green;Você já possui esta nave! Clique em Subir para a Nave."
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  if not hasPilotLicense() then
    self.statusMsg = "^red;COMPRA BLOQUEADA: Obtenha a Licença de Piloto na Máquina de Realidade Virtual ao lado!"
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  local price = ship.price or 1000
  local pixels = player.currency("money") or 0
  if pixels < price then
    self.statusMsg = string.format("^red;Pixels insuficientes! Você tem %d e precisa de %d Pixels.", pixels, price)
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  if not player.consumeCurrency("money", price) then
    self.statusMsg = "^red;Não foi possível concluir a compra. Tente novamente."
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  player.upgradeShip({
    shipLevel = ship.shipLevel or 3,
    maxFuel = ship.maxFuel or 1000,
    crewSize = ship.crewSize or 2,
    shipSpeed = ship.shipSpeed or 15.0,
    capabilities = ship.capabilities or { "teleport", "planetTravel", "systemTravel" }
  })
  player.giveEssentialItem("beamaxe", "beamaxe")
  player.setProperty("spacebound_hasShip", true)
  player.setProperty("spacebound_shipDestroyed", false)
  player.setProperty("spacebound_shipSeized", false)
  self.justPurchased = true
  self.statusMsg = "^green;Parabéns! Nave comprada (combustível 100%) e Manipulador de Matéria equipado!"
  pane.playSound("/sfx/interface/ship_powerup.ogg")
  refreshUi()
end

function beamToShip()
  if not hasAnyShip() then
    self.statusMsg = "^red;Você precisa possuir uma nave ativa antes de embarcar!"
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end
  pane.playSound("/sfx/interface/warp.ogg")
  player.warp("OwnShip", "beam")
  pane.dismiss()
end
