function patch(data)
  for i, v in pairs(data.mainMenuButtons) do
    if v.key == "multiplayer" then
      v.offset[2] = 75
    elseif v.key == "options" then
      v.offset[2] = 48
      v.button = "/interface/title/multiplayer.png"
      v.hover = "/interface/title/multiplayerover.png"
    elseif v.key == "quit" then
      v.offset[2] = 20
      v.button = "/interface/title/multiplayer.png"
      v.hover = "/interface/title/multiplayerover.png"
    elseif v.key == "back" then
      v.offset[2] = 20
      v.button = "/interface/title/multiplayer.png"
      v.hover = "/interface/title/multiplayerover.png"
    end
  end
  data.skyBackdropDarken = jarray{0, 0, 0, 64}
  data.backdropImages = jarray{
    jarray{
      jarray{0, 0},
      "/interface/title/spacebound.png",
      0.5,
      jarray{0.5, 0.5},
      {}
    }
  }
  data.scripts = jarray{"/interface/title/title.lua"}
  return data
end
