local VALID_SPECIES = {
  human = true, avian = true, apex = true, floran = true,
  hylotl = true, glitch = true, novakid = true
}

function init()
  refresh()
end

function update(dt)
  refresh()
end

function refresh()
  local hasLicense = player.getProperty("spacebound_pilotLicense") == true
  if hasLicense then
    widget.setText("lblLicenseStatus", "^green;Licença de Piloto: APROVADA OK (Você já pode comprar sua nave!)")
    widget.setText("btnEnterVR", "REPETIR SIMULADOR VR")
  else
    widget.setText("lblLicenseStatus", "^orange;Licença de Piloto: NÃO ADQUIRIDA - Faça o treino na sua nave!")
    widget.setText("btnEnterVR", "ENTRAR NA NAVE VR")
  end
end

function enterVR()
  pane.playSound("/sfx/interface/warp.ogg")
  local sp = string.lower(tostring(player.species() or "human"))
  if not VALID_SPECIES[sp] then sp = "human" end
  local uid = player.uniqueId()
  -- Reseta progresso de simulação VR para guiar do passo 1 ao 4 na nave real da classe
  player.setProperty("spacebound_vrStep", 0)
  if uid and uid ~= "" then
    player.warp("InstanceWorld:vrtutorial_" .. sp .. ":" .. tostring(uid), "beam")
  else
    player.warp("InstanceWorld:vrtutorial_" .. sp, "beam")
  end
  pane.dismiss()
end
