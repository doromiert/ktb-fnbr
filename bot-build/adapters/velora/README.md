# Velora bot decisions

This source adapter targets the heal and reload evaluators in [Velora at afea548](https://github.com/Jeremy1926/Velora/tree/afea5485126224423d2217f487160aedbc3f71c3). It reuses [KTB's policy](../../policy/KtbBotPolicy.h). No game or server binaries are installed by these tools.

* A bot can defer a heal in sight of a nearby threat. Storm survival and emergency heals at 40 health or below stay with Velora.
* A bot can postpone topping up a partially loaded weapon under visible pressure. An empty magazine can still be reloaded.
* Both checks require a currently seen target and a sight alpha of at least 0.5. A remembered target alone cannot trigger either decision.

## Check the adapter

Run these commands from the KTB root with Python 3 and a C++17 compiler. The first uses only fixtures. The second stages the reviewed evaluator files from an existing checkout, compiles the changed decision blocks against test doubles and checks that altered inputs are rejected.

```sh
bot-build/test-velora
bot-build/test-velora /path/to/Velora
python3 bot-build/adapters/velora/stage.py /path/to/Velora /tmp/new-velora-overlay
```

The last command writes a separate source overlay to a new directory. It preserves the upstream MIT notice. KTB's policy and adapter are GPL-3.0-only. Review the overlay before building a server. These checks do not build a complete Velora server, validate a match or provide navigation, construction or KTB settings support.
