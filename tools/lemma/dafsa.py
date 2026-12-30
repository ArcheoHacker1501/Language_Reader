# Language Reader — builds the tables "written form -> base form" (core/www/lemma/<code>.bin).
# Licensed under GPL-3.0-or-later.
"""Build a minimal acyclic automaton (DAFSA) for a form -> lemma table.

Entry string (bytes):  utf8(form) + 0x00 + rule
  rule = [cut] + added bytes     (drop `cut` bytes from the end of the form, append the added bytes)
All final states are leaves (one form has one lemma), so the automaton has a single final state, address 0.

File layout: states in reverse post-order (root at offset 0).
  state = arcs;  arc = label byte, varint v;  v = (addr << 2) | (next << 1) | last
  addr = distance of the target state's first byte from the END of the file (0 = final state)
  next = the target is the state that starts right after this state's last arc
"""
import sys

SEP = 0


def rule_for(form: bytes, lemma: bytes) -> bytes:
    n = min(len(form), len(lemma)); p = 0
    while p < n and form[p] == lemma[p]:
        p += 1
    cut = len(form) - p
    assert cut < 255
    return bytes([cut]) + lemma[p:]


def build(entries):
    """entries: sorted list of distinct byte strings, none a prefix of another. Returns (states, root_id)."""
    register = {(): 0}
    states = [()]
    path_nodes = [[]]
    path_labels = []
    prev = b''
    reg_get = register.get
    for w in entries:
        n = min(len(w), len(prev)); cp = 0
        while cp < n and w[cp] == prev[cp]:
            cp += 1
        for i in range(len(path_labels) - 1, cp - 1, -1):
            sig = tuple(path_nodes[i + 1])
            sid = reg_get(sig)
            if sid is None:
                sid = len(states); register[sig] = sid; states.append(sig)
            node = path_nodes[i]; node.append(path_labels[i]); node.append(sid)
        del path_nodes[cp + 1:]; del path_labels[cp:]
        for c in w[cp:]:
            path_labels.append(c); path_nodes.append([])
        prev = w
    for i in range(len(path_labels) - 1, -1, -1):
        sig = tuple(path_nodes[i + 1])
        sid = reg_get(sig)
        if sid is None:
            sid = len(states); register[sig] = sid; states.append(sig)
        node = path_nodes[i]; node.append(path_labels[i]); node.append(sid)
    root = tuple(path_nodes[0])
    states.append(root)
    return states, len(states) - 1


def varint(v):
    out = bytearray()
    while True:
        b = v & 127; v >>= 7
        if v:
            out.append(b | 128)
        else:
            out.append(b); return bytes(out)


def serialize(states, root):
    addr = [None] * len(states)
    addr[0] = 0
    chunks = []
    total = 0
    last_emitted = -1
    # iterative post-order
    stack = [(root, 0)]
    while stack:
        sid, k = stack[-1]
        sig = states[sid]
        pushed = False
        while k < len(sig):
            t = sig[k + 1]; k += 2
            if addr[t] is None and t != 0:
                # not emitted yet and not on the stack (acyclic): descend
                stack[-1] = (sid, k)
                stack.append((t, 0)); pushed = True
                break
        if pushed:
            continue
        stack.pop()
        if addr[sid] is not None:
            continue
        narcs = len(sig) // 2
        b = bytearray()
        for j in range(narcs):
            label = sig[2 * j]; t = sig[2 * j + 1]
            last = 1 if j == narcs - 1 else 0
            if t != 0 and t == last_emitted:
                v = 2 | last
            else:
                v = (addr[t] << 2) | last
            b.append(label); b += varint(v)
        chunks.append(bytes(b)); total += len(b)
        addr[sid] = total
        last_emitted = sid
    chunks.reverse()
    return b''.join(chunks)


def lookup(fsa: bytes, form: bytes):
    N = len(fsa); pos = 0
    for b in form + bytes([SEP]):
        target = -1
        while True:
            label = fsa[pos]; pos += 1
            v = 0; sh = 0
            while True:
                x = fsa[pos]; pos += 1
                v |= (x & 127) << sh; sh += 7
                if not x & 128: break
            if label == b:
                if v & 2:
                    while not v & 1:
                        pos += 1; v = 0; sh = 0
                        while True:
                            x = fsa[pos]; pos += 1
                            v |= (x & 127) << sh; sh += 7
                            if not x & 128: break
                    target = pos
                else:
                    target = N - (v >> 2)
                break
            if v & 1 or label > b:
                break
        if target < 0 or (target >= N and b != SEP):
            return None
        if target >= N:
            return None
        pos = target
    out = bytearray()
    while pos < N:
        label = fsa[pos]; pos += 1
        v = 0; sh = 0
        while True:
            x = fsa[pos]; pos += 1
            v |= (x & 127) << sh; sh += 7
            if not x & 128: break
        out.append(label)
        pos = pos if v & 2 else N - (v >> 2)
    return bytes(out)


def apply_rule(form: bytes, rule: bytes) -> bytes:
    return form[:len(form) - rule[0]] + rule[1:]
