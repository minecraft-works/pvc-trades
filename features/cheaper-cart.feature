Feature: Cheaper cart
  As a player who adds trades to the cart one by one
  I want the cart to tell me when the same items cost less elsewhere
  So that I can switch to the cheaper shops without searching again

  @cart @cheaper-cart
  Scenario: Swap the one item, then undo it
    Given two farms sell golden carrots, one for half the price of the other
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I open the cart dialog
    Then the cart says "Save 50 % on 1 item"
    When I review the cheaper cart
    Then the review suggests "Carrot farm 2" instead of "Carrot farm 1" for "128 Golden carrot"
    And the chip of "128 Golden carrot" reads "−50 %" with the tooltip "Saves 64 Emerald"
    And the review has one button, "Swap 1 item"
    When I press the review's "Swap 1 item"
    Then the cart holds the trade "64 Golden carrot for 32 Emerald" 2 times
    And the cart does not hold the trade "64 Golden carrot for 64 Emerald"
    And the cart dialog lists 1 trade
    And the cart says nothing about a cheaper cart
    When I undo the change
    Then the cart holds the trade "64 Golden carrot for 64 Emerald" 2 times
    And the cart does not hold the trade "64 Golden carrot for 32 Emerald"
    And the cart says "Save 50 % on 1 item"
    And the cheaper cart's Review has the focus

  # Its code loads after the first data load (ADR-021): drawn as the cart opens, not a moment later above the lines
  @cart @cheaper-cart
  Scenario: The notice is there as the cart opens, so the lines never move down under the pointer
    Given two farms sell golden carrots, one for half the price of the other
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 1 time
    And I open the cart dialog, noting where its first line is drawn
    Then the cart says "Save 50 % on 1 item"
    And the cart's first line is still where it was drawn

  @cart @cheaper-cart @error
  Scenario: Swap items one by one, one of them can't be bought in full
    Given two farms sell golden carrots and sand, one for half the price of the other
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I add the trade "64 Sand for 8 Emerald" to the cart 1 time
    And "Carrot farm 2" sells out of sand
    And I open the cart dialog
    Then the cart says "1 item can't be bought in full · 1 cheaper"
    When I review the cheaper cart
    Then the chip of "64 Sand" reads "can't buy in full"
    And the review has a Swap button per item and "Swap all 2 items"
    When I swap "128 Golden carrot" in the review
    Then the cart holds the trade "64 Golden carrot for 32 Emerald" 2 times
    And the review has one button, "Swap 1 item"
    And the review's "Swap 1 item" has the focus
    When I press "Enter"
    Then the cart holds the trade "64 Sand for 16 Emerald" 1 time
    And the cart does not hold the trade "64 Sand for 8 Emerald"
    And the cart says nothing about a cheaper cart

  @cart @cheaper-cart
  Scenario: A saving through an estimated exchange rate is marked ≈
    Given a farm sells golden carrots for Inactivity tickets, and another for half as much in Emerald
    When I add the trade "64 Golden carrot for 2 Inactivity ticket" to the cart 1 time
    And I open the cart dialog
    Then the cart says "Save ≈ 50 % on 1 item"
    When I review the cheaper cart
    Then the chip of "64 Golden carrot" reads "≈ −50 %" with the tooltip "Saves ≈ 32 Emerald (≈: an exchange rate behind this is an estimate)"

  @cart @cheaper-cart
  Scenario: Hide the suggestion
    Given two farms sell golden carrots, one for half the price of the other
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I open the cart dialog
    And I hide the cheaper cart's suggestion
    Then the cart says nothing about a cheaper cart

  @cart @cheaper-cart
  Scenario: No notice when the cart is already the cheapest
    Given two farms sell golden carrots, one for half the price of the other
    When I add the trade "64 Golden carrot for 32 Emerald" to the cart 2 times
    And I open the cart dialog
    Then the cart says nothing about a cheaper cart

  # Carrot farm 2's offer is the swap of "Swap the one item, then undo it":
  # only leaving it out keeps the cart quiet
  @cart @cheaper-cart @full-chest
  Scenario: No swap to a shop whose chest is full
    Given two farms sell golden carrots, one for half the price of the other but with its chest full
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I open the cart dialog
    Then the cart says nothing about a cheaper cart

  @cart @cheaper-cart @hide
  Scenario: No swap to a shop I hid on an earlier visit
    Given I hid all shops of "Farmer 2" on an earlier visit
    And two farms sell golden carrots, one for half the price of the other
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I open the cart dialog
    Then the cart says nothing about a cheaper cart

  # The notice goes away with the swap: the focus stays in the cart, not lost to the page
  @cart @cheaper-cart @keyboard
  Scenario: Review and swap by keyboard, the focus kept in the cart
    Given two farms sell golden carrots, one for half the price of the other
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I open the cart dialog
    And I press Tab until the cheaper cart's Review has the focus
    And I press "Enter"
    Then the cheaper cart's review is open
    And the cheaper cart's Review has the focus
    When I press Tab until the review's "Swap 1 item" has the focus
    And I press "Enter"
    Then the cart holds the trade "64 Golden carrot for 32 Emerald" 2 times
    And the cart says nothing about a cheaper cart
    And the cart dialog's body has the focus

  @cart @cheaper-cart @touch
  Scenario: On a touch screen the review is a tap away, its buttons made for a finger
    Given two farms sell golden carrots, one for half the price of the other
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I tap the cart button
    Then the cart says "Save 50 % on 1 item"
    When I tap the cheaper cart's Review
    Then the cheaper cart's buttons should be at least 44 pixels tall
    When I tap the review's "Swap 1 item"
    Then the cart holds the trade "64 Golden carrot for 32 Emerald" 2 times
    When I tap Undo in the toast
    Then the cart holds the trade "64 Golden carrot for 64 Emerald" 2 times
    And the cart says "Save 50 % on 1 item"
