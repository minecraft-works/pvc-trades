Feature: Trade row context menu
  As a player
  I want to copy a shop's location or a sentence about its trade, and look up its items
  So that I can share it in chat and find other offers

  Background:
    Given the app is loaded with mock shop data

  @context-menu
  Scenario: Copy the coordinates of a trade
    When I right-click the first trade
    And I choose "Copy coordinates" from the context menu
    Then the clipboard should hold the coordinates of the first trade
    And the context menu should be closed

  @context-menu
  Scenario: Copy a chat message about a trade
    When I right-click the first trade
    And I choose "Copy chat message" from the context menu
    Then the clipboard should hold a sentence with the item, the cost and the coordinates of the first trade

  @context-menu
  Scenario: Copy an advertisement for a trade
    When I right-click the first trade
    And I choose "Copy advertisement" from the context menu
    Then the clipboard should hold an advertisement listing 1 trade

  @context-menu @copy @keyboard @error
  Scenario: Coordinates the browser won't copy show selected, to copy by hand
    Given the browser refuses to copy
    When I right-click the first trade
    And I choose "Copy coordinates" from the context menu
    Then the context menu should be closed
    And the copy dialog should show the coordinates of the first trade, selected
    When I press "Escape"
    Then the copy dialog should be closed
    And the first trade should have the focus

  @context-menu @copy @touch @error
  Scenario: On a touch screen too, what the browser won't copy shows selected
    Given the browser refuses to copy
    When I long-press the first trade
    And I choose "Copy coordinates" from the context menu
    Then the copy dialog should show the coordinates of the first trade, selected

  @context-menu @selection
  Scenario: Ctrl+click and Shift+click select trades without opening the map
    When I Ctrl+click the first trade
    Then 1 trade should be selected
    When I Shift+click the third trade
    Then 3 trades should be selected
    And the Map view should be closed

  @context-menu @selection
  Scenario: Advertise several selected trades at once
    When I Ctrl+click the first trade
    And I Shift+click the third trade
    And I right-click the first trade
    And I choose "Copy advertisement" from the context menu
    Then the clipboard should hold an advertisement listing 3 trades

  @context-menu @selection @keyboard
  Scenario: Select trades with the keyboard only
    When I focus the first trade
    And I press "Control+Space"
    And I press "Shift+ArrowDown"
    And I press "Shift+ArrowDown"
    Then 3 trades should be selected
    When I press "Shift+ArrowUp"
    Then 2 trades should be selected
    When I press "Escape"
    Then 0 trades should be selected

  @context-menu @touch
  Scenario: A long press on a trade opens the context menu instead of the map
    When I long-press the first trade
    Then the context menu should be visible
    And the Map view should be closed

  @context-menu @touch
  Scenario: Tapping another trade only closes the context menu
    When I long-press the first trade
    And I tap the third trade
    Then the context menu should be closed
    And the Map view should be closed

  @context-menu
  Scenario: Clicking another trade only closes the context menu
    When I right-click the first trade
    And I click the third trade
    Then the context menu should be closed
    And the Map view should be closed
    When I click the third trade
    Then the map dialog should be visible

  @context-menu @keyboard
  Scenario: Escape closes the context menu without copying
    When I right-click the first trade
    And I press "Escape"
    Then the context menu should be closed

  @context-menu
  Scenario: Look up the sold item on the Minecraft Wiki
    When I right-click the first trade
    Then the context menu should offer a Minecraft Wiki link opening in a new tab
    And the context menu should not offer to buy in bulk

  @context-menu
  Scenario: Find where else to buy an item of a trade
    When I right-click the first trade
    And I choose "Buy" for the first item in the context menu
    Then the Buying search should hold that item as an exact name
    And the Paying search should be empty
    And the context menu should be closed

  @context-menu
  Scenario: Find where to sell the cost item of a trade
    When I right-click the first trade
    And I choose "Sell" for the last item in the context menu
    Then the Paying search should hold that item as an exact name
    And the Buying search should be empty

  @context-menu
  Scenario: No sell search for an item no shop takes as payment
    When I search for "Blaze rod" in the want field
    And the want field's suggestions should be open
    And I press "Escape"
    And I right-click the first trade
    Then the context menu should not offer to sell "Blaze rod"

  @context-menu @selection
  Scenario: No wiki links when several trades are selected
    When I Ctrl+click the first trade
    And I Shift+click the third trade
    And I right-click the first trade
    Then the context menu should offer no Minecraft Wiki link
