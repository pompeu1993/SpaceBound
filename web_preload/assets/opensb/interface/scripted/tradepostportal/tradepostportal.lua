function init()
end

function update(dt)
end

function warpSpawnPlanet()
  pane.playSound("/sfx/interface/warp.ogg")
  player.warp("InstanceWorld:spawnplanet=outpost", "beam")
  pane.dismiss()
end
