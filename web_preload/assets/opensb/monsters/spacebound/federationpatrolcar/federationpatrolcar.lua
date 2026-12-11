require "/scripts/vec2.lua"

-- Facção exclusiva da Polícia da Federação Galáctica (team = 99):
-- Ataca jogadores procurados E monstros selvagens da natureza (team 0/1), nunca ataca outros policiais!
local POLICE_TEAM = { type = "enemy", team = 99 }

function init()
  self.stars = config.getParameter("wantedStars", 1)
  self.targetId = config.getParameter("targetPlayerId")
  self.phase = "approach" -- approach -> deploy -> support -> leave
  self.timer = 0
  self.sirenTick = 0
  self.fireCd = 1.0
  self.deployed = false
  self.lifeTime = 0
  monster.setDamageTeam(POLICE_TEAM)
  monster.setAggressive(true)
  animator.setAnimationState("body", "fly")
  message.setHandler("spacebound_despawnPolice", function()
    self.phase = "leave"
    self.lifeTime = math.max(self.lifeTime, 22)
    monster.setDropPool(nil)
  end)
end

function findTargetPos()
  -- Prioriza o jogador procurado alvo (ou qualquer jogador com wantedStars > 0!)
  if self.targetId and world.entityExists(self.targetId) then
    local st = tonumber(world.entityStatusProperty(self.targetId, "spacebound_wantedStars")) or 0
    if st > 0 then
      return world.entityPosition(self.targetId), true
    end
  end
  local players = world.entityQuery(mcontroller.position(), 85, { includedTypes = { "player" }, order = "nearest" })
  for _, pid in ipairs(players) do
    local st = tonumber(world.entityStatusProperty(pid, "spacebound_wantedStars")) or 0
    if st > 0 then
      self.targetId = pid
      return world.entityPosition(pid), true
    end
  end
  -- Se ninguém mais está procurado (despistado!), mas foi invocado via Admin Panel, aproxima do jogador próximo para deploy uma vez
  if not self.deployed and #players > 0 and config.getParameter("adminSpawned", false) then
    self.targetId = players[1]
    return world.entityPosition(players[1]), true
  end
  return nil, false
end

function deployFederationSquad(pos, targetPos)
  if self.deployed then return end
  self.deployed = true
  local lvl = math.max(1, math.min(6, self.stars + 1))
  local soldierCount = (self.stars >= 5) and 3 or ((self.stars >= 3) and 3 or 2)

  for i = 1, soldierCount do
    local offX = (i - (soldierCount + 1) / 2) * 2.6
    local dropPos = { pos[1] + offX, pos[2] - 2.2 }
    world.spawnNpc(dropPos, "human", "federationsoldier", lvl, nil, {
      damageTeam = 99,
      damageTeamType = "enemy"
    })
  end

  -- 3+ estrelas: Drones Policiais da Federação (facção policial team 99, separada da natureza!)
  if self.stars >= 3 then
    world.spawnMonster("peacekeeperdrone", { pos[1] - 3, pos[2] - 1 }, {
      level = lvl, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
    })
  end
  if self.stars >= 4 then
    world.spawnMonster("peacekeeperdrone", { pos[1] + 3, pos[2] - 1 }, {
      level = lvl, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
    })
  end

  -- 5 estrelas (MÁXIMO): Drones Pesados + Robôs de Batalha (Bobot) na facção policial team 99!
  if self.stars >= 5 then
    world.spawnMonster("heavydrone", { pos[1], pos[2] + 2 }, {
      level = lvl + 1, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
    })
    world.spawnMonster("bobot", { pos[1] - 2, pos[2] - 2 }, {
      level = lvl + 1, aggressive = true, damageTeam = 99, damageTeamType = "enemy"
    })
  end
  sb.logInfo("[SpaceBound Police] Carro Voador desembarcou %s soldados (estrelas=%s, team=99)", tostring(soldierCount), tostring(self.stars))
end

function update(dt)
  self.lifeTime = self.lifeTime + dt
  self.sirenTick = self.sirenTick + dt
  -- Alterna luz azul e vermelha da sirene no carro voador!
  if math.floor(self.sirenTick * 6) % 2 == 0 then
    animator.setLightColor("sirenLight", { 50, 130, 255 })
  else
    animator.setLightColor("sirenLight", { 255, 55, 55 })
  end

  local pos = mcontroller.position()
  local targetPos, hasWanted = findTargetPos()

  if not targetPos or not hasWanted or self.lifeTime > 38 then
    mcontroller.setVelocity({ 10, 26 })
    if self.lifeTime > 42 or (not hasWanted and self.lifeTime > 4) then
      monster.setDropPool(nil)
      status.setResource("health", 0)
    end
    return
  end

  if self.phase == "approach" then
    local hoverGoal = { targetPos[1] + ((pos[1] < targetPos[1]) and -5 or 5), targetPos[2] + 7.5 }
    local toGoal = vec2.sub(hoverGoal, pos)
    local dist = vec2.mag(toGoal)
    if dist < 2.6 or self.lifeTime > 6.5 then
      self.phase = "deploy"
      self.timer = 1.6
      mcontroller.setVelocity({ 0, 0 })
      deployFederationSquad(pos, targetPos)
    else
      local speed = math.min(28, dist * 3.4)
      mcontroller.setVelocity(vec2.mul(vec2.norm(toGoal), speed))
      mcontroller.controlFace(toGoal[1] >= 0 and 1 or -1)
    end

  elseif self.phase == "deploy" then
    self.timer = self.timer - dt
    mcontroller.setVelocity({ 0, math.sin(self.lifeTime * 5) * 1.2 })
    if self.timer <= 0 then
      self.phase = (self.stars >= 3) and "support" or "leave"
      self.timer = 12.0
    end

  elseif self.phase == "support" then
    self.timer = self.timer - dt
    local orbitGoal = { targetPos[1] + math.sin(self.lifeTime * 1.3) * 10, targetPos[2] + 9 }
    local toGoal = vec2.sub(orbitGoal, pos)
    mcontroller.setVelocity(vec2.mul(vec2.norm(toGoal), math.min(18, vec2.mag(toGoal) * 2)))
    mcontroller.controlFace((targetPos[1] >= pos[1]) and 1 or -1)

    self.fireCd = self.fireCd - dt
    if self.fireCd <= 0 then
      self.fireCd = (self.stars >= 5) and 1.1 or 1.8
      local aim = vec2.norm(vec2.sub(targetPos, pos))
      world.spawnProjectile("blueplasmabullet", { pos[1], pos[2] - 1.2 }, entity.id(), aim, false, {
        power = 6 + self.stars * 2,
        speed = 48
      })
    end
    if self.timer <= 0 then
      self.phase = "leave"
    end

  else
    -- Decola de volta para o céu
    mcontroller.setVelocity({ 18, 28 })
    if self.lifeTime > 24 then
      monster.setDropPool(nil)
      status.setResource("health", 0)
    end
  end
end

function shouldDie()
  return status.resource("health") <= 0
end
