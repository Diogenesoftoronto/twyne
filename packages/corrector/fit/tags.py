"""The parts of speech, in the order the engine numbers them."""
TAGS = ("CC CD DT EX FW IN JJ JJR JJS MD NN NNP NNPS NNS PDT PRP PRP$ RB RBR RBS RP TO UH VB VBD VBG VBN VBP VBZ "
        "WDT WP WP$ WRB NPS PRV NVC STOP COMMA DASH COLON OPEN CLOSE BRACKET OTHER").split()
ID = {t: i for i, t in enumerate(TAGS)}
WORDS = 36  # the rest are points, and are never in doubt
