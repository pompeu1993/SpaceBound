function init()
  self.planets = world.getProperty("spacebound_solar_planets") or {}
  self.statusMsg = "^#cbd5e1;O 1o planeta (Planeta Inicial) tem viagem GRATUITA! Escolha seu destino:"
  refreshUi()
end

function update(dt)
  if #self.planets == 0 then
    self.planets = world.getProperty("spacebound_solar_planets") or {}
  end
  refreshUi()
end

function refreshUi()
  local pixels = player.currency("money") or 0
  widget.setText("lblPixels", "^yellow;" .. tostring(pixels))
  widget.setText("lblStatus", self.statusMsg)

  for i = 1, 5 do
    local p = self.planets[i]
    if p then
      local name = p.name or ("Planeta " .. tostring(i))
      local biome = p.biome or "Desconhecido"
      local threat = p.threat or 1
      -- O 1o planeta (Planeta Inicial com Cidade + Acampamento + Central de Teleporte) é SEMPRE GRÁTIS!
      local price = (i == 1) and 0 or (p.price or (i * 100))
      widget.setText("lblName" .. i, string.format("^cyan;%d. %s%s", i, name, i == 1 and " (Inicial)" or ""))
      if i == 1 then
        widget.setText("lblInfo" .. i, string.format("^#94a3b8;Bioma: %s * Cidade + Central de Teleporte", biome))
        widget.setText("lblPrice" .. i, "^green;GRATIS!")
      else
        widget.setText("lblInfo" .. i, string.format("^#94a3b8;Bioma: %s  *  Ameaça Nv.%d", biome, math.floor(threat)))
        widget.setText("lblPrice" .. i, string.format("%s%d px", pixels >= price and "^green;" or "^orange;", price))
      end
      widget.setButtonEnabled("btnGo" .. i, true)
    else
      widget.setText("lblName" .. i, string.format("^#64748b;%d. Rota indisponível", i))
      widget.setText("lblInfo" .. i, "^#475569;Aguardando mapeamento do sistema solar...")
      widget.setText("lblPrice" .. i, "^#64748b;---")
      widget.setButtonEnabled("btnGo" .. i, false)
    end
  end
end

function travelTo(idx)
  local p = self.planets[idx]
  if not p or not p.coordinate then
    self.statusMsg = "^red;Destino ainda não disponível. Tente novamente em instantes."
    pane.playSound("/sfx/interface/clickon_error.ogg")
    refreshUi()
    return
  end

  local price = (idx == 1) and 0 or (p.price or (idx * 100))
  if price > 0 then
    local pixels = player.currency("money") or 0
    if pixels < price then
      self.statusMsg = string.format("^red;Pixels insuficientes para %s! Você tem %d e precisa de %d Pixels.", p.name or "este planeta", pixels, price)
      pane.playSound("/sfx/interface/clickon_error.ogg")
      refreshUi()
      return
    end

    if not player.consumeCurrency("money", price) then
      self.statusMsg = "^red;Não foi possível debitar a passagem. Tente novamente."
      pane.playSound("/sfx/interface/clickon_error.ogg")
      refreshUi()
      return
    end
  end

  pane.playSound("/sfx/interface/warp.ogg")
  player.warp("CelestialWorld:" .. tostring(p.coordinate), "beam")
  pane.dismiss()
end

function travel1() travelTo(1) end
function travel2() travelTo(2) end
function travel3() travelTo(3) end
function travel4() travelTo(4) end
function travel5() travelTo(5) end
