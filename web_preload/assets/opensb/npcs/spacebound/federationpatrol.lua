-- SpaceBound: Soldado Galáctico de Ronda do Acampamento e Cidade do Planeta Inicial
-- - Modo Pacífico (friendly team 1): faz ronda contínua pela cidade/acampamento e ataca monstros selvagens da natureza!
-- - Modo Alerta (enemy team 99): persegue e atira em jogadores procurados (wantedStars > 0) — facção separada da natureza!
require "/scripts/vec2.lua"

function init()
  local pos = mcontroller.position()
  self.homeX = config.getParameter("patrolCenterX", pos[1])
  self.patrolRadius = config.getParameter("patrolRadius", 16.0)
  self.patrolDir = (math.random() < 0.5) and 1 or -1
  self.pauseTimer = 0
  self.fireCd = 0.6
  self.sayCd = 0
  self.alertMode = false
  self.alertTimer = 0
  npc.setDamageTeam({ type = "friendly", team = 1 })
  npc.setInteractive(true)
end

function interact(args)
  if self.alertMode then
    npc.say("RENDA-SE EM NOME DA FEDERACAO GALACTICA!")
    return
  end
  local lines = {
    "Soldado Galactico em ronda! A Central de Teleporte fica no centro da cidade.",
    "Mantenha a paz na cidade! Qualquer roubo ou ataque aciona a Policia da Federacao.",
    "Estamos protegendo a cidade contra criaturas selvagens da natureza."
  }
  npc.say(lines[math.random(1, #lines)])
end

function findTargets(pos)
  -- 1. Procura jogadores procurados (wantedStars > 0) próximos
  local wantedPlayer = nil
  local wantedPos = nil
  local bestDist = 999
  local players = world.entityQuery(pos, 26, { includedTypes = { "player" } })
  for _, pid in ipairs(players) do
    local stars = tonumber(world.entityStatusProperty(pid, "spacebound_wantedStars")) or 0
    if stars > 0 then
      local ppos = world.entityPosition(pid)
      if ppos and not world.lineTileCollision({ pos[1], pos[2] + 0.7 }, ppos) then
        local d = vec2.mag(vec2.sub(ppos, pos))
        if d < bestDist then
          bestDist = d
          wantedPlayer = pid
          wantedPos = ppos
        end
      end
    end
  end
  if wantedPlayer then
    return "wanted", wantedPlayer, wantedPos
  end

  -- 2. Procura monstros selvagens da natureza (enemy com team ~= 99!) para defender a cidade/acampamento!
  local wildMonster = nil
  local wildPos = nil
  bestDist = 999
  local monsters = world.entityQuery(pos, 22, { includedTypes = { "monster" } })
  for _, mid in ipairs(monsters) do
    local dt = world.entityDamageTeam(mid)
    if dt and dt.type == "enemy" and dt.team ~= 99 then
      local mpos = world.entityPosition(mid)
      if mpos and not world.lineTileCollision({ pos[1], pos[2] + 0.7 }, mpos) then
        local d = vec2.mag(vec2.sub(mpos, pos))
        if d < bestDist then
          bestDist = d
          wildMonster = mid
          wildPos = mpos
        end
      end
    end
  end
  if wildMonster then
    return "monster", wildMonster, wildPos
  end
  return nil, nil, nil
end

function update(dt)
  local pos = mcontroller.position()
  self.fireCd = math.max(0, (self.fireCd or 0) - dt)
  self.sayCd = math.max(0, (self.sayCd or 0) - dt)

  local kind, targetId, targetPos = findTargets(pos)

  if kind == "wanted" then
    if not self.alertMode then
      self.alertMode = true
      -- Facção exclusiva da Polícia da Federação (team 99): ataca jogadores procurados E monstros da natureza!
      npc.setDamageTeam({ type = "enemy", team = 99 })
      if self.sayCd <= 0 then
        self.sayCd = 10.0
        npc.say("SUSPEITO PROCURADO AVISTADO NA RONDA! ABRA FOGO!")
      end
    end
    self.alertTimer = 14.0
    engageTarget(pos, targetPos, dt, true)
    return
  end

  if self.alertMode then
    self.alertTimer = (self.alertTimer or 0) - dt
    if self.alertTimer <= 0 then
      self.alertMode = false
      npc.setDamageTeam({ type = "friendly", team = 1 })
      if self.sayCd <= 0 then
        self.sayCd = 10.0
        npc.say("Suspeito perdido de vista. Retomando ronda no setor.")
      end
    end
  end

  -- Defende o acampamento e a cidade contra monstros da natureza!
  if kind == "monster" and targetPos then
    if not self.alertMode then
      npc.setDamageTeam({ type = "friendly", team = 1 })
    end
    engageTarget(pos, targetPos, dt, false)
    return
  end

  -- Ronda contínua calma pelo acampamento e cidade
  if (self.pauseTimer or 0) > 0 then
    self.pauseTimer = self.pauseTimer - dt
    return
  end

  if pos[1] >= self.homeX + self.patrolRadius then
    self.patrolDir = -1
    self.pauseTimer = 2.0 + math.random() * 2.5
    mcontroller.controlFace(-1)
    return
  elseif pos[1] <= self.homeX - self.patrolRadius then
    self.patrolDir = 1
    self.pauseTimer = 2.0 + math.random() * 2.5
    mcontroller.controlFace(1)
    return
  end

  -- Verifica degrau (sobe 1 bloco) ou parede/abismo
  local dir = self.patrolDir
  local wallLow = world.lineTileCollision({ pos[1], pos[2] - 0.8 }, { pos[1] + dir * 1.4, pos[2] - 0.8 })
  local wallHigh = world.lineTileCollision({ pos[1], pos[2] + 1.0 }, { pos[1] + dir * 1.4, pos[2] + 1.0 })
  local floorAhead = world.lineTileCollision({ pos[1] + dir * 1.5, pos[2] - 1.5 }, { pos[1] + dir * 1.5, pos[2] - 4.5 })

  if (wallLow and wallHigh) or not floorAhead then
    self.patrolDir = -dir
    self.pauseTimer = 1.6 + math.random() * 1.8
    mcontroller.controlFace(self.patrolDir)
    return
  elseif wallLow and not wallHigh and mcontroller.onGround() then
    mcontroller.controlJump()
  end

  mcontroller.controlMove(dir, false)
  mcontroller.controlFace(dir)
  npc.setAimPosition({ pos[1] + dir * 10, pos[2] + 0.5 })
end

function engageTarget(pos, targetPos, dt, isPlayerTarget)
  local toTarget = vec2.sub(targetPos, pos)
  local dist = vec2.mag(toTarget)
  local dir = (toTarget[1] >= 0) and 1 or -1
  mcontroller.controlFace(dir)
  npc.setAimPosition(targetPos)

  if dist > 8.5 then
    local wallLow = world.lineTileCollision({ pos[1], pos[2] - 0.8 }, { pos[1] + dir * 1.4, pos[2] - 0.8 })
    if wallLow and mcontroller.onGround() then
      mcontroller.controlJump()
    end
    mcontroller.controlMove(dir, true)
  elseif dist < 4.0 then
    mcontroller.controlMove(-dir, false)
  end

  if self.fireCd <= 0 and dist <= 22.0 then
    self.fireCd = isPlayerTarget and 0.95 or 0.75
    local muzzle = { pos[1] + dir * 1.1, pos[2] + 0.4 }
    local aim = vec2.norm(vec2.sub(targetPos, muzzle))
    world.spawnProjectile("blueplasmabullet", muzzle, entity.id(), aim, false, {
      power = isPlayerTarget and 10 or 14,
      speed = 54
    })
  end
end
