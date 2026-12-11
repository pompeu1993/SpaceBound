function init()
  self.contractId = config.getParameter("contractId")
  self.objectiveText = config.getParameter("objectiveText", "Complete o contrato e retorne a SpawnPlanet")
  quest.setObjectiveList({ { self.objectiveText, false } })
end

function update(dt)
  if self.contractId then
    local active = player.getProperty("spacebound_contracts") or {}
    if player.getProperty("spacebound_completed_" .. self.contractId) then
      player.setProperty("spacebound_completed_" .. self.contractId, false)
      quest.complete()
      return
    end
    if not active[self.contractId] then
      quest.complete()
      return
    end
  end
end
