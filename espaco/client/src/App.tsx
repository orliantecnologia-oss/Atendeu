import { createActionClient } from "@hatch/space-sdk/client";
import type { Actions } from "../../server/src/actions";
import { Painel, type Chamar, type Estado } from "./Painel";

const api = createActionClient<typeof Actions>();

const chamar: Chamar = async (op, args = {}) => {
  const { ok, estado, erro } = await api.multbot({ op, args: JSON.stringify(args) });
  if (!ok || !estado) throw new Error(erro ?? "O MultBot não respondeu.");
  return JSON.parse(estado) as Estado;
};

export function App() {
  return <Painel chamar={chamar} />;
}

export default App;
