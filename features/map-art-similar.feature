Feature: Map art grouped by colour
  As a player browsing map art
  I want like pictures together, each group on lines of its own
  So that a series stays together, and trusted players can fix what the colours got wrong

  The colours group the photos (ADR-049 section 14); in a
  browser paired with a trusted account, Arrange moves photos between groups
  by hand, for everyone (section 15).

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art @sync
  Scenario: A move between groups is saved, and still there after a reload
    Given a trusted player's game mod sent three pictures of water and three of fire
    And this browser is paired with the trusted player's account
    And the app is open
    When I open the Map Art page
    Then the water pictures stand on a line of their own, and so do the fire pictures
    When I arrange and drag "Water 1" onto the fire pictures
    Then "Water 1" stands with the fire pictures, in a group made by hand
    When I open the Map Art page again
    Then "Water 1" stands with the fire pictures, in a group made by hand

  @map-art @sync
  Scenario: An account that is not trusted may not regroup the pictures
    Given a trusted player's game mod sent three pictures of water and three of fire
    And this browser is paired with an account that is not trusted
    And the app is open
    When I open the Map Art page
    And I arrange and drag "Water 1" onto the fire pictures
    Then I should see the message "Your account may not change the map art on the website (it is not a trusted one)."
    And the water pictures stand on a line of their own, and so do the fire pictures

  @map-art
  Scenario: A browser that is not paired with Sync has no Arrange
    Given players sent three pictures of water and three of fire, mixed
    And the app is open
    When I open the Map Art page
    Then the water pictures stand on a line of their own, and so do the fire pictures
    And the Map Art page offers no Arrange

  @map-art @keyboard
  Scenario: Pick a photo and move it to another group by keyboard
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange and pick "Water 1" with the keyboard
    And I press Enter on Move here of the fire pictures
    Then "Water 1" stands with the fire pictures, in a group made by hand
    And the sync Worker was told to put those 4 maps in one group

  @map-art
  Scenario: While arranging, the arrange bar stays at the window's foot, however far the photos go
    Given players sent 150 pictures, "Sunset" among them
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I scroll the page halfway down in a short window
    Then the arrange bar stands at the window's foot
  @map-art @touch
  Scenario: On a phone the arrange bar says what is picked on one line, its buttons under it
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the screen is a phone's, 390 pixels wide
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    Then the arrange bar says "Pick the maps to put together" on one line
  @map-art @keyboard
  Scenario: Done ends arranging and gives the focus back to Arrange
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange and pick "Water 1" with the keyboard
    And I press Enter on the arrange bar's "Done"
    Then Arrange is off, with the focus
  @map-art @keyboard
  Scenario: A picked photo stays picked when the view shows again
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange and pick "Water 1" with the keyboard
    And I choose the "Trades" tab
    And I open the Map Art page
    Then "Water 1" is still picked, and the arrange bar says "1 map picked"
  @map-art
  Scenario: A picked photo goes into a new group, and back to the colours
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange and pick "Water 1" with the keyboard
    And I choose "New group" in the arrange bar
    Then "Water 1" stands in a group of its own, made by hand
    And I should see the message "Moved 1 picture."
    When I pick "Water 1"
    And I choose "Back to automatic" in the arrange bar
    Then the water pictures stand on a line of their own, and so do the fire pictures
    And the sync Worker was told to let the colours group 1 map again

  @map-art
  Scenario: Moving with nothing picked says what to do
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I arrange and choose "New group" with nothing picked
    Then I should see the message "Pick the pictures to move first, or drag them."

  @map-art @error
  Scenario: A move that cannot reach the sync Worker is told, and the groups stay
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the sync Worker cannot be reached
    And the app is open
    When I open the Map Art page
    And I arrange and drag "Water 1" onto the fire pictures
    Then I should see the message "Couldn’t save. Check your connection and try again."
    And the water pictures stand on a line of their own, and so do the fire pictures

  @map-art @error
  Scenario: Colours that fail to load are told, and the photos stay newest first
    Given players sent three pictures of water and three of fire, but their colours cannot be loaded
    And the app is open
    When I open the Map Art page
    Then I should see the message "Couldn’t load the colours to group by. Check your connection and try again."
    And the photos stay newest first, on one line

  @map-art
  Scenario: Sorting by Last added or Size shows one flat list without group dividers, and Colour groups them again
    Given players sent three pictures of water and three of fire, mixed
    And the app is open
    When I open the Map Art page
    Then the water pictures stand on a line of their own, and so do the fire pictures
    When I sort the map art by "Last added"
    Then the photos stay newest first, on one line
    When I sort the map art by "Size"
    Then the photos are on one line without group dividers
    When I sort the map art by "Colour"
    Then the water pictures stand on a line of their own, and so do the fire pictures

  @map-art @error
  Scenario: Colours that fail to load do not block sorting by Size
    Given players saw "Sunset" twice side by side on a wall, the right one upside down, and "Chess" on its own, without colours
    And the app is open
    When I open the Map Art page
    And I sort the map art by "Size"
    Then the page lists "Wall" then "Chess"

  @map-art @touch
  Scenario: On a touch screen a photo is picked and moved with taps
    Given players sent three pictures of water and three of fire, mixed
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange and tap the pick circle of "Water 1"
    And I tap Move here of the fire pictures
    Then "Water 1" stands with the fire pictures, in a group made by hand

  @map-art
  Scenario: Moving a photo into a new group halfway down a gallery shows the moved photo
    Given players sent 150 pictures, "Sunset" among them
    And this browser is paired with a trusted account
    And the app is open
    When I open the Map Art page
    And I turn on Arrange
    And I scroll halfway down the Map Art page
    And I pick a visible picture and put it in a new group
    Then the moved photo is visible in the window, clear of the bars, with focus