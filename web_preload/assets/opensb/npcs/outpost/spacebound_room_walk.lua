-- SpaceBound: Movimentação natural dos NPCs especiais dentro do próprio cômodo
RoomWalk = {}

function RoomWalk.init(state, leftRange, rightRange)
  local pos = mcontroller.position()
  if storage and storage.sbHomeX and storage.sbMinX and storage.sbMaxX then
    state.homeX = storage.sbHomeX
    state.homeY = storage.sbHomeY or pos[2]
    state.minX = storage.sbMinX
    state.maxX = storage.sbMaxX
  else
    state.homeX = pos[1]
    state.homeY = pos[2]
    state.minX = pos[1] - (leftRange or 4.5)
    state.maxX = pos[1] + (rightRange or 4.5)
  end
  state.walkMode = "idle"
  state.walkTimer = 2.0 + math.random() * 3.0
  state.targetX = state.homeX
  state.talkPause = 0

  if message and message.setHandler then
    message.setHandler("spacebound_relocate", function(_, _, newPos, lRange, rRange)
      if type(newPos) == "table" and newPos[1] and newPos[2] then
        mcontroller.setPosition(newPos)
        state.homeX = newPos[1]
        state.homeY = newPos[2]
        state.minX = newPos[1] - (lRange or leftRange or 1.2)
        state.maxX = newPos[1] + (rRange or rightRange or 1.2)
        state.targetX = newPos[1]
        state.walkMode = "idle"
        state.walkTimer = 2.5
        if storage then
          storage.sbHomeX = state.homeX
          storage.sbHomeY = state.homeY
          storage.sbMinX = state.minX
          storage.sbMaxX = state.maxX
        end
        return true
      end
      return false
    end)
  end
end

function RoomWalk.pauseForTalk(state, seconds)
  state.talkPause = math.max(state.talkPause or 0, seconds or 4.5)
  state.walkMode = "idle"
  state.walkTimer = 3.0 + math.random() * 2.5
end

function RoomWalk.update(state, dt, nearbyPlayerPos)
  if not state.homeX then
    RoomWalk.init(state, 4.5, 4.5)
  end
  local pos = mcontroller.position()

  if (state.talkPause or 0) > 0 then
    state.talkPause = math.max(0, state.talkPause - dt)
    if nearbyPlayerPos then
      mcontroller.controlFace(nearbyPlayerPos[1] >= pos[1] and 1 or -1)
    end
    return
  end

  -- Se o jogador estiver bem perto (< 2.8 blocos) para conversar, o NPC para e olha para ele
  if nearbyPlayerPos then
    local dx = nearbyPlayerPos[1] - pos[1]
    local dy = nearbyPlayerPos[2] - pos[2]
    if (dx * dx + dy * dy) <= 8.0 then
      mcontroller.controlFace(dx >= 0 and 1 or -1)
      state.walkMode = "idle"
      state.walkTimer = 1.8
      return
    end
  end

  state.walkTimer = (state.walkTimer or 2.0) - dt

  if state.walkMode == "idle" then
    if nearbyPlayerPos then
      mcontroller.controlFace(nearbyPlayerPos[1] >= pos[1] and 1 or -1)
    end
    if state.walkTimer <= 0 then
      -- Escolhe um novo ponto dentro dos limites do cômodo
      local span = math.max(1.0, state.maxX - state.minX)
      local chosen = state.minX + math.random() * span
      if math.abs(chosen - pos[1]) < 1.5 then
        chosen = (pos[1] - state.minX > state.maxX - pos[1]) and (state.minX + 0.8) or (state.maxX - 0.8)
      end
      state.targetX = chosen
      state.walkMode = "walk"
      state.walkTimer = 4.5
    end
  else
    local dx = (state.targetX or state.homeX) - pos[1]
    if math.abs(dx) < 0.6 or state.walkTimer <= 0 then
      state.walkMode = "idle"
      state.walkTimer = 2.8 + math.random() * 3.8
      return
    end
    local dir = (dx >= 0) and 1 or -1
    -- Verifica se há parede à frente ou precipício no piso para nunca sair do cômodo ou ficar travado
    local wallAhead = world.lineTileCollision({ pos[1], pos[2] }, { pos[1] + dir * 1.4, pos[2] })
    local floorAhead = world.lineTileCollision({ pos[1] + dir * 1.2, pos[2] - 1.5 }, { pos[1] + dir * 1.2, pos[2] - 3.6 })
    if wallAhead or not floorAhead then
      state.walkMode = "idle"
      state.walkTimer = 2.5 + math.random() * 2.5
      return
    end
    -- Se por acaso saiu dos limites do cômodo, volta suavemente
    if pos[1] < state.minX - 1.0 then dir = 1 elseif pos[1] > state.maxX + 1.0 then dir = -1 end
    mcontroller.controlMove(dir, false)
    mcontroller.controlFace(dir)
  end
end
