local MODULES = {
  {
    title = "^cyan;Módulo 1/4 - Como Lidar com sua Nave",
    body = "^white;Sua nave é sua base móvel na galáxia:\n* Use o botão ^cyan;Subir para a Nave^white; (barra lateral direita) para embarcar de qualquer lugar seguro.\n* Na cabine estão: a ^yellow;Cadeira do Capitão^white; (navegação), o ^yellow;Teletransportador^white;, a ^yellow;Escotilha de Combustível^white; e o ^cyan;Terminal S.A.I.L.^white;.\n* Se sua nave for apreendida pela Federação, volte ao Trade Post e fale com o ^yellow;Corretor de Seguros^white;!",
    btn = "SIMULAR CONTROLES DA NAVE",
    doneMsg = "^green;[VR 1/4 OK] Sistemas de bordo, cabine e controles verificados com sucesso!"
  },
  {
    title = "^cyan;Módulo 2/4 - Como Descer para Planetas",
    body = "^white;Para explorar planetas com sua nave em órbita:\n* Interaja com o ^cyan;Teletransportador^white; da nave (tecla ^yellow;[E]^white; ou toque ^yellow;USAR^white;) ou clique em ^cyan;Descer ao Planeta^white; na barra direita.\n* Você também pode retornar a ^green;SpawnPlanet^white; a qualquer momento pelo Teletransportador da nave.\n* Ao conquistar sua licença você também recebe o ^cyan;Manipulador de Matéria^white; equipado para minerar planetas!",
    btn = "SIMULAR DESCIDA AO PLANETA",
    doneMsg = "^green;[VR 2/4 OK] Procedimento de teleporte planetário e retorno concluído!"
  },
  {
    title = "^cyan;Módulo 3/4 - Como Reabastecer a Nave",
    body = "^white;Viagens entre sistemas consomem combustível FTL:\n* Sua primeira nave comprada já vem com tanque ^cyan;100% cheio (1000 / 1000)^white;.\n* Para reabastecer depois, colete ^#c4b5fd;Combustível Erchius Líquido / Cristal^white; em luas ou compre na loja ^green;Expresso Infinito^white; em SpawnPlanet.\n* Abra a ^yellow;Escotilha de Combustível^white; atrás da cabine, insira o combustível e clique em Abastecer!",
    btn = "SIMULAR REABASTECIMENTO",
    doneMsg = "^green;[VR 3/4 OK] Reator abastecido (1000/1000) - gerenciamento de combustível aprovado!"
  },
  {
    title = "^cyan;Módulo 4/4 - Navegar entre Planetas e Sistemas",
    body = "^white;Dominando a navegação espacial:\n* Sente-se na ^yellow;Cadeira do Capitão^white; para abrir o ^cyan;Console de Navegação^white;.\n* Clique em um planeta do sistema atual para voar até a órbita (sem gastar FTL), ou dê zoom out para selecionar ^#c4b5fd;outros sistemas estelares^white; (usa combustível).\n* Cuidado ao explorar planetas habitados: infrações acionam a ^red;Horda de Exterminadores T-800 da Federação^white;!",
    btn = "CONCLUIR E OBTER LICENÇA",
    doneMsg = "^green;PARABÉNS! LICENÇA DE PILOTO CONCEDIDA + Manipulador de Matéria equipado!"
  }
}

function init()
  local alreadyLicensed = player.getProperty("spacebound_pilotLicense") == true
  self.completedCount = alreadyLicensed and #MODULES or (player.getProperty("spacebound_vrStep") or 0)
  self.feedback = alreadyLicensed
    and "^green;Você já possui a Licença de Piloto! Volte a SpawnPlanet para comprar sua nave."
    or "^#cbd5e1;Leia as instruções e clique no botão roxo para concluir cada simulação."
  refreshUi()
end

function update(dt)
end

function refreshUi()
  local total = #MODULES
  local licensed = player.getProperty("spacebound_pilotLicense") == true
  local stepIdx = math.min(self.completedCount + 1, total)

  widget.setText("lblProgress", string.format("^#c4b5fd;Progresso VR: %d / %d módulos", self.completedCount, total))

  if licensed or self.completedCount >= total then
    widget.setText("lblBadge", "^green;LICENÇA APROVADA OK")
    widget.setText("lblStepTitle", "^green;Licença de Piloto Galáctico - APROVADA!")
    widget.setText("lblStepBody", "^white;Você completou com sucesso os 4 módulos do Simulador de Realidade Virtual:\n  ^green;OK^white; Operação e sistemas da nave\n  ^green;OK^white; Descer para planetas e retorno orbital\n  ^green;OK^white; Reabastecimento do reator de combustível\n  ^green;OK^white; Navegação entre planetas e sistemas estelares\n\n^cyan;Volte a SpawnPlanet e fale com o Vendedor de Naves para comprar sua nave!")
    widget.setText("btnPractice", "TREINO CONCLUÍDO OK")
    widget.setButtonEnabled("btnPractice", false)
    widget.setText("btnReturn", "VOLTAR A SPAWNPLANET")
    widget.setButtonEnabled("btnReturn", true)
  else
    local m = MODULES[stepIdx]
    widget.setText("lblBadge", string.format("^yellow;ETAPA %d DE %d", stepIdx, total))
    widget.setText("lblStepTitle", m.title)
    widget.setText("lblStepBody", m.body)
    widget.setText("btnPractice", m.btn)
    widget.setButtonEnabled("btnPractice", true)
    widget.setText("btnReturn", "SAIR DO SIMULADOR")
    widget.setButtonEnabled("btnReturn", true)
  end

  widget.setText("lblSimFeedback", self.feedback)
end

function runStep()
  local total = #MODULES
  if self.completedCount >= total then
    return
  end

  local nextIdx = self.completedCount + 1
  local m = MODULES[nextIdx]
  self.completedCount = nextIdx
  player.setProperty("spacebound_vrStep", self.completedCount)
  self.feedback = m.doneMsg

  if self.completedCount >= total then
    player.setProperty("spacebound_pilotLicense", true)
    player.giveEssentialItem("beamaxe", "beamaxe")
    pane.playSound("/sfx/interface/ship_powerup.ogg")
  else
    pane.playSound("/sfx/interface/clickon_success.ogg")
  end

  refreshUi()
end

function returnSpawn()
  pane.playSound("/sfx/interface/warp.ogg")
  player.warp("InstanceWorld:spawnplanet=outpost", "beam")
  pane.dismiss()
end
