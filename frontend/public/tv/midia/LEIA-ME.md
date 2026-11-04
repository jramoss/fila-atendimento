# Apresentação da TV (estado ocioso)

Enquanto não há chamada na tela, a TV alterna os itens de `midia.json`. Ao chamar uma senha, a
apresentação some na hora e os vídeos pausam; quando a TV volta a ficar ociosa, ela segue para o
próximo item. A TV relê a lista a cada 5 minutos, sem precisar reiniciar.

## Como usar

1. Copie as imagens e os vídeos para **esta pasta** (`frontend/public/tv/midia/`).
2. Liste cada item em `midia.json`, na ordem em que devem aparecer.

```json
{
  "itens": [
    { "tipo": "texto",  "titulo": "Cuide das mãos", "texto": "Use álcool em gel.", "duracao": 10 },
    { "tipo": "imagem", "arquivo": "campanha-vacina.jpg", "legenda": "Vacinação até sexta", "duracao": 15 },
    { "tipo": "video",  "arquivo": "institucional.mp4", "legenda": "Conheça nossa unidade" }
  ]
}
```

| Campo | Para quê |
|---|---|
| `tipo` | `texto`, `imagem` ou `video` |
| `titulo` e `texto` | conteúdo do slide de texto |
| `arquivo` | nome do arquivo nesta pasta (png, jpg, jpeg, webp, gif, mp4 ou webm) |
| `legenda` | faixa de texto sobre a imagem ou o vídeo (opcional) |
| `duracao` | segundos na tela. Vídeo avança sozinho ao terminar; `duracao` é só o limite |

## Regras

- Vídeos tocam **sem som** (o navegador só inicia vídeo automático se estiver mudo). O som da TV
  continua reservado aos avisos de chamada.
- Só são aceitos nomes simples de arquivo desta pasta. Caminhos, `..` e endereços externos são ignorados.
- Item inválido é ignorado. Se nenhum item for válido, a TV mostra avisos padrão.
- Depois de mudar arquivos, reconstrua a imagem (`docker compose up -d --build app`), pois a pasta
  `frontend/public` é copiada para a imagem.
