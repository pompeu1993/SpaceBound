function init()
  self.rebuildCost = config.getParameter("rebuildCost", 500)
  self.seizureFine = config.getParameter("seizureFine", 750)
  self.feedback = nil
  self.rebuiltNow = false
  refreshUi()
end

function update(dt)
  refreshUi()
end

function refreshUi()
  local pixels = player.currency("money") or 0
  local seized = (player.getProperty("spacebound_shipSeized") == true) and (not self.rebuiltNow)
  local destroyed = (player.getProperty("spacebound_shipDestroyed") == true) and (not self.rebuiltNow)
  local upgrades = player.shipUpgrades() or {}
  local hasActiveShip = self.rebuiltNow or ((not destroyed) and (not seized) and ((upgrades.shipLevel or 0) >= 1))

  local activeCost = seized and self.seizureFine or self.rebuildCost
  widget.setText("lblPixels", "^yellow;" .. tostring(pixels))

  if seized then
    widget.setText("lblCost", string.format("^orange;Multa da Federação para liberar nave apreendida: %d Pixels", activeCost))
    widget.setText("lblPolicyStatus", "^red;APREENDIDA")
    widget.setText("lblShipStateTitle", "^red;NAVE APREENDIDA PELA FEDERAÇÃO GALÁCTICA!")
    widget.setText("lblShipStateDesc", "^white;Você foi preso pela Polícia da Federação Galáctica. Seus itens roubados foram confiscados e sua nave está apreendida no pátio orbital.\n\nPague a fiança/liberação abaixo para recuperar sua nave e voltar a voar!")
    widget.setButtonEnabled("btnRebuild", true)
    widget.setText("btnRebuild", string.format("LIBERAR (%d px)", activeCost))
    widget.setButtonEnabled("btnBeam", false)
  elseif destroyed then
    widget.setText("lblCost", string.format("^yellow;Franquia de reconstrução do seguro: %d Pixels", activeCost))
    widget.setText("lblPolicyStatus", "^red;NAVE DESTRUÍDA")
    widget.setText("lblShipStateTitle", "^red;ALERTA: Sua nave foi destruída em combate!")
    widget.setText("lblShipStateDesc", "^white;Enquanto sua nave não for reconstruída pelo seguro, seu ponto de renascimento (spawn) permanece em ^cyan;SpawnPlanet^white; e você não pode embarcar.\n\nAcione o seguro abaixo para reconstruir sua nave completa com combustível 100% cheio!")
    widget.setButtonEnabled("btnRebuild", true)
    widget.setText("btnRebuild", string.format("RECONSTRUIR (%d px)", activeCost))
    widget.setButtonEnabled("btnBeam", false)
  elseif hasActiveShip then
    widget.setText("lblCost", string.format("^yellow;Franquia Seguro: %d px  *  Liberação Apreensão: %d px", self.rebuildCost, self.seizureFine))
    widget.setText("lblPolicyStatus", "^green;OPERACIONAL OK")
    widget.setText("lblShipStateTitle", "^green;Sua nave está operacional e segurada!")
    widget.setText("lblShipStateDesc", "^white;Sua nave espacial está ativa e coberta pela apólice galáctica.\n\nCaso perca sua nave em batalha ou seja apreendida pela ^red;Federação Galáctica^white;, você retornará a SpawnPlanet para recuperá-la aqui.")
    widget.setButtonEnabled("btnRebuild", false)
    widget.setText("btnRebuild", "NAVE INTACTA OK")
    widget.setButtonEnabled("btnBeam", true)
  else
    widget.setText("lblCost", string.format("^yellow;Franquia Seguro: %d px  *  Liberação Apreensão: %d px", self.rebuildCost, self.seizureFine))
    widget.setText("lblPolicyStatus", "^orange;SEM NAVE")
    widget.setText("lblShipStateTitle", "^orange;Você ainda não possui uma nave segurada")
    widget.setText("lblShipStateDesc", "^white;Faça o treinamento na ^#c4b5fd;Máquina de Realidade Virtual^white; para conquistar sua Licença de Piloto e compre sua primeira nave com o ^cyan;Capitão Marcos (Vendedor de Naves)^white;.")
    widget.setButtonEnabled("btnRebuild", false)
    widget.setText("btnRebuild", "INDISPONÍVEL")
    widget.setButtonEnabled("btnBeam", false)
  end

  if self.feedback then
    widget.setText("lblFeedback", self.feedback)
  elseif seized then
    widget.setText("lblFeedback", pixels >= activeCost and "^green;Saldo suficiente! Clique em LIBERAR para recuperar sua nave apreendida." or string.format("^orange;Você precisa de %d Pixels para pagar a multa da Federação.", activeCost))
  elseif destroyed then
    widget.setText("lblFeedback", pixels >= activeCost and "^green;Saldo suficiente! Clique em RECONSTRUIR para recuperar sua nave." or string.format("^orange;Você precisa de %d Pixels para acionar o seguro.", activeCost))
  else
    widget.setText("lblFeedback", "^#94a3b8;Seguro Espacial & Liberação de Naves - SpaceBound.")
  end
end

function rebuildShip()
  local seized = (player.getProperty("spacebound_shipSeized") == true) and (not self.rebuiltNow)
  local destroyed = (player.getProperty("spacebound_shipDestroyed") == true) and (not self.rebuiltNow)
  if not destroyed and not seized then
    pane.playSound("/sfx/interface/clickon_error.ogg")
    return
  end

  local cost = seized and self.seizureFine or self.rebuildCost
  local pixels = player.currency("money") or 0
  if pixels < cost then
    self.feedback = string.format("^red;Pixels insuficientes! Você tem %d e precisa de %d Pixels.", pixels, cost)
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  if not player.consumeCurrency("money", cost) then
    self.feedback = "^red;Erro ao debitar Pixels. Tente novamente."
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  local targetLevel = player.getProperty("spacebound_destroyedShipLevel") or 3
  if targetLevel < 3 then targetLevel = 3 end

  player.setProperty("spacebound_shipDestroyed", false)
  player.setProperty("spacebound_shipSeized", false)
  player.upgradeShip({
    shipLevel = targetLevel,
    maxFuel = 1000,
    crewSize = 2,
    shipSpeed = 15.0,
    capabilities = { "teleport", "planetTravel", "systemTravel" }
  })
  self.rebuiltNow = true
  self.feedback = seized
    and "^green;Multa paga! Sua nave foi liberada da apreensão com combustível 100% cheio!"
    or "^green;Seguro acionado! Sua nave foi reconstruída com combustível 100% cheio!"
  pane.playSound("/sfx/interface/ship_powerup.ogg")
  refreshUi()
end

function beamToShip()
  local seized = (player.getProperty("spacebound_shipSeized") == true) and (not self.rebuiltNow)
  local destroyed = (player.getProperty("spacebound_shipDestroyed") == true) and (not self.rebuiltNow)
  local upgrades = player.shipUpgrades() or {}
  if destroyed or seized or ((not self.rebuiltNow) and (upgrades.shipLevel or 0) < 1) then
    pane.playSound("/sfx/interface/clickon_error.ogg")
    return
  end
  pane.playSound("/sfx/interface/warp.ogg")
  player.warp("OwnShip", "beam")
  pane.dismiss()
end
