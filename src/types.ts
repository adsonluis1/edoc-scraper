export interface Tramite {
  tramite: string;
  "enviado-em": string;
  "de-secretaria-setor": string;
  "de-funcionario": string;
  "para-secretaria-setor": string;
  "para-funcionario": string;
  "recebido-em": string;
}

export interface Processo {
  valor: string;
  tramites: Tramite[];
}
